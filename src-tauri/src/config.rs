use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

pub const CONFIG_FILE: &str = "netease_config.json";
pub const COOKIES_FILE: &str = "netease_cookies.json";
pub const SAVED_ACCOUNTS_FILE: &str = "netease_saved_accounts.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLyricStyle {
    pub font_size: f64,
    pub color_index: u32,
    pub show_translation: bool,
    pub locked: bool,
    pub font_weight: u32,
    pub stroke_style: String,
}

impl Default for DesktopLyricStyle {
    fn default() -> Self {
        Self {
            font_size: 26.0,
            color_index: 0,
            show_translation: true,
            locked: false,
            font_weight: 700,
            stroke_style: "shadow".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub enabled: bool,
    pub toggle_play: String,
    pub prev_track: String,
    pub next_track: String,
    pub toggle_lyric: String,
    pub toggle_like: String,
    pub vol_up: String,
    pub vol_down: String,
    pub cycle_fx: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            toggle_play: "Ctrl+Alt+Space".into(),
            prev_track: "Ctrl+Alt+Left".into(),
            next_track: "Ctrl+Alt+Right".into(),
            toggle_lyric: "Ctrl+Alt+L".into(),
            toggle_like: "Ctrl+Alt+H".into(),
            vol_up: "Ctrl+Alt+Up".into(),
            vol_down: "Ctrl+Alt+Down".into(),
            cycle_fx: "Ctrl+Alt+S".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfig {
    pub close_to_tray: bool,
    pub open_at_login: bool,
    pub video_decode_mode: String,
    pub auto_check_update: bool,
    pub auto_install_update: bool,
    pub desktop_lyric_style: DesktopLyricStyle,
    pub hotkeys: HotkeyConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfigPatch {
    pub close_to_tray: Option<bool>,
    pub open_at_login: Option<bool>,
    pub video_decode_mode: Option<String>,
    pub auto_check_update: Option<bool>,
    pub auto_install_update: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfigResponse {
    pub config: DesktopConfig,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuDecodeStatus {
    pub active_mode: String,
    pub video_decode: String,
    pub gpu_compositing: String,
    pub rasterization: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearCacheResult {
    pub ok: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackState {
    pub title: String,
    pub artist: String,
    pub is_playing: bool,
}

impl Default for PlaybackState {
    fn default() -> Self {
        Self {
            title: "cTunes".into(),
            artist: String::new(),
            is_playing: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWordPayload {
    pub start: f64,
    pub duration: f64,
    pub text: String,
}

fn default_playback_rate() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricPayload {
    pub text: String,
    pub translation: String,
    pub is_playing: bool,
    #[serde(default)]
    pub words: Vec<LyricWordPayload>,
    #[serde(default)]
    pub playback_time: f64,
    #[serde(default = "default_playback_rate")]
    pub playback_rate: f64,
    #[serde(default)]
    pub line_key: String,
    #[serde(default)]
    pub sync_seq: u64,
}

impl Default for LyricPayload {
    fn default() -> Self {
        Self {
            text: "cTunes · 桌面歌词".into(),
            translation: String::new(),
            is_playing: false,
            words: Vec::new(),
            playback_time: 0.0,
            playback_rate: 1.0,
            line_key: String::new(),
            sync_seq: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub struct ProgrammaticResize {
    pub height: u32,
    pub expires_at: Instant,
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub startup_video_decode_mode: String,
    pub startup_browser_args: String,
    pub config: Mutex<Value>,
    pub cookies: Mutex<HashMap<String, String>>,
    pub http: RwLock<reqwest::Client>,
    pub is_quitting: AtomicBool,
    pub power_save_active: AtomicBool,
    pub active_downloads: Mutex<HashMap<i64, crate::downloads::ActiveDownload>>,
    pub last_playback_state: Mutex<PlaybackState>,
    pub last_lyric_payload: Mutex<LyricPayload>,
    pub lyric_base_height: Mutex<u32>,
    pub lyric_programmatic_resize: Mutex<Option<ProgrammaticResize>>,
    pub dropped_files: Mutex<HashSet<PathBuf>>,
    pub font_lock: tokio::sync::Mutex<()>,
}

pub fn resolve_data_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let p = PathBuf::from(appdata).join("com.bocchichan.neteaseplayer");
            let _ = fs::create_dir_all(&p);
            return p;
        }
    }
    let fallback = std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".ctunes-data");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn read_json_object(dir: &Path, file_name: &str) -> Value {
    let path = dir.join(file_name);
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if val.is_object() {
                return val;
            }
        }
    }
    json!({})
}

pub fn write_json_value(dir: &Path, file_name: &str, value: &Value) {
    let _ = fs::create_dir_all(dir);
    let path = dir.join(file_name);
    if let Ok(text) = serde_json::to_string_pretty(value) {
        let _ = fs::write(path, text);
    }
}

pub fn load_cookies_map(dir: &Path) -> HashMap<String, String> {
    let val = read_json_object(dir, COOKIES_FILE);
    let mut map = HashMap::new();
    if let Some(obj) = val.as_object() {
        for (k, v) in obj {
            if let Some(s) = v.as_str() {
                map.insert(k.clone(), s.to_string());
            }
        }
    }
    map
}

pub fn save_cookies_map(dir: &Path, cookies: &HashMap<String, String>) {
    let mut obj = serde_json::Map::new();
    for (k, v) in cookies {
        obj.insert(k.clone(), Value::String(v.clone()));
    }
    write_json_value(dir, COOKIES_FILE, &Value::Object(obj));
}

pub fn get_video_decode_mode(cfg: &Value) -> String {
    if cfg.get("videoDecodeMode").and_then(|v| v.as_str()) == Some("software") {
        "software".into()
    } else {
        "hardware".into()
    }
}

pub fn get_desktop_lyric_style(cfg: &Value) -> DesktopLyricStyle {
    let style = cfg.get("desktopLyricStyle").and_then(|v| v.as_object());
    let font_weight = match style
        .and_then(|s| s.get("fontWeight"))
        .and_then(|v| v.as_u64())
        .unwrap_or(700)
    {
        400 => 400,
        _ => 700,
    };
    let stroke_style = match style
        .and_then(|s| s.get("strokeStyle"))
        .and_then(|v| v.as_str())
        .unwrap_or("shadow")
    {
        "outline" => "outline",
        "none" => "none",
        _ => "shadow",
    }
    .to_string();
    DesktopLyricStyle {
        font_size: style
            .and_then(|s| s.get("fontSize"))
            .and_then(|v| v.as_f64())
            .unwrap_or(26.0),
        color_index: style
            .and_then(|s| s.get("colorIndex"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as u32,
        show_translation: style
            .and_then(|s| s.get("showTranslation"))
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        locked: style
            .and_then(|s| s.get("locked"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        font_weight,
        stroke_style,
    }
}

pub fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(12))
        .pool_idle_timeout(Duration::from_secs(60))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub fn get_hotkey_config(cfg: &Value) -> HotkeyConfig {
    let defaults = HotkeyConfig::default();
    let Some(obj) = cfg.get("hotkeys").and_then(|v| v.as_object()) else {
        return defaults;
    };
    let get_str = |key: &str, fallback: &str| -> String {
        obj.get(key)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| fallback.to_string())
    };
    HotkeyConfig {
        enabled: obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(defaults.enabled),
        toggle_play: get_str("togglePlay", &defaults.toggle_play),
        prev_track: get_str("prevTrack", &defaults.prev_track),
        next_track: get_str("nextTrack", &defaults.next_track),
        toggle_lyric: get_str("toggleLyric", &defaults.toggle_lyric),
        toggle_like: get_str("toggleLike", &defaults.toggle_like),
        vol_up: get_str("volUp", &defaults.vol_up),
        vol_down: get_str("volDown", &defaults.vol_down),
        cycle_fx: get_str("cycleFx", &defaults.cycle_fx),
    }
}

pub fn save_hotkey_config(state: &AppState, hotkeys: &HotkeyConfig) {
    let mut cfg = state.config.lock().unwrap();
    if !cfg.is_object() {
        *cfg = json!({});
    }
    cfg.as_object_mut().unwrap().insert(
        "hotkeys".to_string(),
        serde_json::to_value(hotkeys).unwrap_or_else(|_| json!({})),
    );
    save_config_locked(state, &cfg);
}

pub fn build_desktop_config(app: &AppHandle, cfg: &Value) -> DesktopConfig {
    let open_at_login = app.autolaunch().is_enabled().unwrap_or(false);
    DesktopConfig {
        close_to_tray: cfg
            .get("closeToTray")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        open_at_login,
        video_decode_mode: get_video_decode_mode(cfg),
        auto_check_update: cfg
            .get("autoCheckUpdate")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        auto_install_update: cfg
            .get("autoInstallUpdate")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        desktop_lyric_style: get_desktop_lyric_style(cfg),
        hotkeys: get_hotkey_config(cfg),
    }
}

pub fn save_config_locked(state: &AppState, cfg: &Value) {
    write_json_value(&state.data_dir, CONFIG_FILE, cfg);
}

pub fn update_lyric_style_patch(state: &AppState, patch: &Value) -> DesktopLyricStyle {
    let mut cfg = state.config.lock().unwrap();
    if !cfg.is_object() {
        *cfg = json!({});
    }
    let obj = cfg.as_object_mut().unwrap();
    let style_entry = obj
        .entry("desktopLyricStyle".to_string())
        .or_insert_with(|| json!({}));
    if !style_entry.is_object() {
        *style_entry = json!({});
    }
    if let (Some(dst), Some(src)) = (style_entry.as_object_mut(), patch.as_object()) {
        for (k, v) in src {
            dst.insert(k.clone(), v.clone());
        }
    }
    let result = get_desktop_lyric_style(&cfg);
    save_config_locked(state, &cfg);
    result
}

pub fn load_lyric_bounds(state: &AppState) -> Option<LyricBounds> {
    let cfg = state.config.lock().unwrap();
    let b = cfg.get("desktopLyricBounds")?;
    Some(LyricBounds {
        x: b.get("x")?.as_i64()? as i32,
        y: b.get("y")?.as_i64()? as i32,
        width: b.get("width")?.as_u64()? as u32,
        height: b.get("height")?.as_u64()? as u32,
    })
}

pub fn save_lyric_bounds(state: &AppState, bounds: &LyricBounds) {
    let mut cfg = state.config.lock().unwrap();
    if !cfg.is_object() {
        *cfg = json!({});
    }
    cfg.as_object_mut().unwrap().insert(
        "desktopLyricBounds".to_string(),
        serde_json::to_value(bounds).unwrap_or_else(|_| json!({})),
    );
    save_config_locked(state, &cfg);
}

fn cache_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(local) = app.path().app_local_data_dir() {
        let eb = local.join("EBWebView").join("Default");
        dirs.push(eb.join("Cache"));
        dirs.push(eb.join("Code Cache"));
        dirs.push(eb.join("GPUCache"));
    }
    if let Ok(cache) = app.path().app_cache_dir() {
        if !dirs.contains(&cache) {
            dirs.push(cache);
        }
    }
    dirs
}

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = fs::metadata(&p) {
            if meta.is_dir() {
                total = total.saturating_add(dir_size(&p));
            } else {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn clear_dir_best_effort(path: &Path) {
    let Ok(entries) = fs::read_dir(path) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let _ = fs::remove_dir_all(&p);
        } else {
            let _ = fs::remove_file(&p);
        }
    }
}

#[tauri::command]
pub fn desktop_get_config(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> DesktopConfig {
    let cfg = state.config.lock().unwrap().clone();
    build_desktop_config(&app, &cfg)
}

#[tauri::command]
pub fn desktop_update_config(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    patch: DesktopConfigPatch,
) -> DesktopConfigResponse {
    if let Some(open_at_login) = patch.open_at_login {
        let mgr = app.autolaunch();
        let _ = if open_at_login {
            mgr.enable()
        } else {
            mgr.disable()
        };
    }

    let snapshot = {
        let mut cfg = state.config.lock().unwrap();
        if !cfg.is_object() {
            *cfg = json!({});
        }
        let obj = cfg.as_object_mut().unwrap();
        if let Some(close_to_tray) = patch.close_to_tray {
            obj.insert("closeToTray".into(), Value::Bool(close_to_tray));
        }
        if let Some(mode) = patch.video_decode_mode {
            if mode == "hardware" || mode == "software" {
                obj.insert("videoDecodeMode".into(), Value::String(mode));
            }
        }
        if let Some(auto_check) = patch.auto_check_update {
            obj.insert("autoCheckUpdate".into(), Value::Bool(auto_check));
        }
        if let Some(auto_install) = patch.auto_install_update {
            obj.insert("autoInstallUpdate".into(), Value::Bool(auto_install));
        }
        save_config_locked(&state, &cfg);
        cfg.clone()
    };

    DesktopConfigResponse {
        config: build_desktop_config(&app, &snapshot),
    }
}

#[tauri::command]
pub fn desktop_get_gpu_status(state: tauri::State<'_, AppState>) -> GpuDecodeStatus {
    let active_mode = state.startup_video_decode_mode.clone();
    let mode_label = if active_mode == "software" {
        "disabled_software"
    } else {
        "enabled_webview2"
    };
    GpuDecodeStatus {
        active_mode,
        video_decode: mode_label.into(),
        gpu_compositing: "enabled_webview2".into(),
        rasterization: "enabled_webview2".into(),
    }
}

#[tauri::command]
pub fn desktop_get_cache_size(app: AppHandle) -> u64 {
    cache_dirs(&app).iter().map(|d| dir_size(d)).sum()
}

#[tauri::command]
pub fn desktop_clear_cache(app: AppHandle) -> ClearCacheResult {
    let dirs = cache_dirs(&app);
    for d in &dirs {
        clear_dir_best_effort(d);
    }
    let size = dirs.iter().map(|d| dir_size(d)).sum();
    ClearCacheResult { ok: true, size }
}
