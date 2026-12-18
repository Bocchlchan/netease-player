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
use tokio::sync::oneshot;

pub const CONFIG_FILE: &str = "netease_config.json";
pub const COOKIES_FILE: &str = "netease_cookies.json";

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
pub struct DesktopConfig {
    pub close_to_tray: bool,
    pub open_at_login: bool,
    pub proxy_rules: String,
    pub video_decode_mode: String,
    pub auto_check_update: bool,
    pub desktop_lyric_style: DesktopLyricStyle,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfigPatch {
    pub close_to_tray: Option<bool>,
    pub open_at_login: Option<bool>,
    pub proxy_rules: Option<String>,
    pub video_decode_mode: Option<String>,
    pub auto_check_update: Option<bool>,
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
pub struct LyricPayload {
    pub text: String,
    pub translation: String,
    pub is_playing: bool,
}

impl Default for LyricPayload {
    fn default() -> Self {
        Self {
            text: "cTunes · 桌面歌词".into(),
            translation: String::new(),
            is_playing: false,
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
    pub active_downloads: Mutex<HashMap<i64, oneshot::Sender<()>>>,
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

pub fn normalize_proxy_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Support Chromium-style "http=host:port;https=host:port" by picking https or http.
    let candidate = if trimmed.contains('=') {
        let mut chosen = None;
        for part in trimmed.split(';') {
            let mut it = part.trim().splitn(2, '=');
            if let (Some(k), Some(v)) = (it.next(), it.next()) {
                let key = k.trim().to_ascii_lowercase();
                let val = v.trim();
                if !val.is_empty() && (key == "https" || (key == "http" && chosen.is_none())) {
                    chosen = Some(val);
                }
            }
        }
        chosen?
    } else {
        trimmed
    };
    if candidate.contains("://") {
        Some(candidate.to_string())
    } else {
        Some(format!("http://{candidate}"))
    }
}

pub fn build_http_client(proxy_rules: &str) -> reqwest::Client {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(12))
        .pool_idle_timeout(Duration::from_secs(60));
    if let Some(proxy_url) = normalize_proxy_url(proxy_rules) {
        if let Ok(proxy) = reqwest::Proxy::all(&proxy_url) {
            builder = builder.proxy(proxy);
        }
    }
    builder.build().unwrap_or_else(|_| reqwest::Client::new())
}

pub fn build_desktop_config(app: &AppHandle, cfg: &Value) -> DesktopConfig {
    let open_at_login = app.autolaunch().is_enabled().unwrap_or(false);
    DesktopConfig {
        close_to_tray: cfg
            .get("closeToTray")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        open_at_login,
        proxy_rules: cfg
            .get("proxyRules")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        video_decode_mode: get_video_decode_mode(cfg),
        auto_check_update: cfg
            .get("autoCheckUpdate")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        desktop_lyric_style: get_desktop_lyric_style(cfg),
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

    let mut new_proxy: Option<String> = None;
    let snapshot = {
        let mut cfg = state.config.lock().unwrap();
        if !cfg.is_object() {
            *cfg = json!({});
        }
        let obj = cfg.as_object_mut().unwrap();
        if let Some(close_to_tray) = patch.close_to_tray {
            obj.insert("closeToTray".into(), Value::Bool(close_to_tray));
        }
        if let Some(proxy_rules) = patch.proxy_rules {
            let trimmed = proxy_rules.trim().to_string();
            obj.insert("proxyRules".into(), Value::String(trimmed.clone()));
            new_proxy = Some(trimmed);
        }
        if let Some(mode) = patch.video_decode_mode {
            if mode == "hardware" || mode == "software" {
                obj.insert("videoDecodeMode".into(), Value::String(mode));
            }
        }
        if let Some(auto_check) = patch.auto_check_update {
            obj.insert("autoCheckUpdate".into(), Value::Bool(auto_check));
        }
        save_config_locked(&state, &cfg);
        cfg.clone()
    };

    if let Some(proxy) = new_proxy {
        let next_client = build_http_client(&proxy);
        if let Ok(mut guard) = state.http.write() {
            *guard = next_client;
        }
    }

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
