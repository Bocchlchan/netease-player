use crate::config::{save_config_locked, save_cookies_map, AppState, SAVED_ACCOUNTS_FILE};
use aes::Aes128;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use cipher::block_padding::Pkcs7;
use cipher::{BlockEncryptMut, KeyInit};
use md5::{Digest, Md5};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

type Aes128EcbEnc = ecb::Encryptor<Aes128>;

const PC_APP_VER_WEAPI: &str = "2.10.11.201538";
pub(crate) const PC_APP_VER_EAPI: &str = "3.1.44.205670";
const PC_OS_VER: &str = "Microsoft-Windows-10-Home-China-build-22621-64bit";
const PC_CLIENT_SIGN: &str = "A0:29:42:EA:F5:F6@@@303030305F303030305F303030305F303030315F363437395F413741305F464132305F304430462@@@@@@916b3d6e-c58d-47f7-a316-8f753e2a075a31244077e6f6945327b380d9d975dbb7";
const PC_DEFAULT_DEVICE_ID: &str = "85AB8BCFA09AAC6B2AB29B93E50D6106B4F62F1D00FF20E0DCB8";
const PC_DEFAULT_NMTID: &str = "00O32WKpzDkizLXCkO0in9gTPrjP8MAAAGJ3_q0hg";
const PC_DEFAULT_WNMCID: &str = "ymuzcu.1691681952443.01.0";
const PC_WEAPI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Safari/605.1.15";
const WATCHMAN_KEY: [i8; 6] = [31, 125, -12, 60, 32, 48];
const WATCHMAN_SALT_1: &str = "dAWsBhCqtOaNLLJ25hBzWbqWXwiK99Wd";
const WATCHMAN_SALT_2: &str = "WoeTpXnDDPhiAvsJUUIY3RdAo2PKaVwi";
const WATCHMAN_DEVICE_ID: &str = "Eyj1ZVEWep5ERQEFFVMuN0xNxLvKykXT";
const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";

const NETEASE_LOGIN_WINDOW_LABEL: &str = "netease-login";
const NETEASE_LOGIN_URL: &str = "https://music.163.com/login";
const NETEASE_COOKIE_URL: &str = "https://music.163.com/";
const NETEASE_ACCOUNT_API_URL: &str = "https://music.163.com/api/nuser/account/get";

const ALLOWED_EAPI_HOSTS: &[&str] = &[
    "clientlog.music.163.com",
    "clientlog3.music.163.com",
    "interface3.music.163.com",
    "interface.music.163.com",
    "interfacepc.music.163.com",
    "music.163.com",
];

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EapiHeaderOverride {
    pub os: Option<String>,
    pub appver: Option<String>,
    pub osver: Option<String>,
    pub check_token: Option<String>,
    pub use_watchman: Option<bool>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn to_signed_8(n: i32) -> i8 {
    ((n & 0xff) as u8) as i8
}

pub(crate) fn generate_watchman_token() -> String {
    let ms = now_ms();
    let hi = (ms >> 32) as i32;
    let lo = (ms & 0xffff_ffff) as i32;
    let c_arr: [i8; 8] = [
        to_signed_8(hi >> 24),
        to_signed_8(hi >> 16),
        to_signed_8(hi >> 8),
        to_signed_8(hi),
        to_signed_8(lo >> 24),
        to_signed_8(lo >> 16),
        to_signed_8(lo >> 8),
        to_signed_8(lo),
    ];
    let mut rnd = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut rnd);
    let d_rnd: [i8; 8] = rnd.map(|b| b as i8);
    let mut edit_e = [0u8; 16];
    for g in 0..16 {
        let f = g >> 1;
        let v = if g % 2 == 0 {
            let d = d_rnd[f] as i32;
            let c = c_arr[f] as i32;
            ((d & 16) >> 4)
                | ((d & 32) >> 3)
                | ((d & 64) >> 2)
                | ((d & 128) >> 1)
                | ((c & 16) >> 3)
                | ((c & 32) >> 2)
                | ((c & 64) >> 1)
                | (c & 128)
        } else {
            let d = d_rnd[f] as i32;
            let c = c_arr[f] as i32;
            (d & 1)
                | ((d & 2) << 1)
                | ((d & 4) << 2)
                | ((d & 8) << 3)
                | ((c & 1) << 1)
                | ((c & 2) << 2)
                | ((c & 4) << 3)
                | ((c & 8) << 4)
        };
        edit_e[g] = (v & 0xff) as u8;
    }
    let edit_hex = hex::encode(edit_e);
    let c_hash_hex = hex::encode(Md5::digest(format!("{edit_hex}{WATCHMAN_SALT_1}").as_bytes()));
    let otp_raw = hex::decode(format!("{}{edit_hex}", &c_hash_hex[..16])).unwrap_or_default();
    let otp = BASE64.encode(otp_raw);
    let t_bytes = Md5::digest(format!("1{WATCHMAN_DEVICE_ID}{otp}{WATCHMAN_SALT_2}").as_bytes());
    let mapped_t = BASE64.encode(t_bytes);
    let json_str = json!({
        "r": 1,
        "d": WATCHMAN_DEVICE_ID,
        "b": otp,
        "t": mapped_t,
    })
    .to_string();
    let mut out = vec![0u8; json_str.len()];
    for (q, &byte) in json_str.as_bytes().iter().enumerate() {
        let ch = byte as i8;
        let k = WATCHMAN_KEY[q % WATCHMAN_KEY.len()];
        let x = ch ^ k;
        out[q] = x.wrapping_neg() as u8;
    }
    hex::encode(out)
}

fn get_or_create_device_id(state: &AppState) -> String {
    let mut cfg = state.config.lock().unwrap();
    if let Some(existing) = cfg.get("deviceId").and_then(|v| v.as_str()) {
        if !existing.is_empty() {
            return existing.to_string();
        }
    }
    let mut bytes = [0u8; 26];
    rand::thread_rng().fill_bytes(&mut bytes);
    let generated = hex::encode_upper(bytes);
    if !cfg.is_object() {
        *cfg = json!({});
    }
    cfg.as_object_mut()
        .unwrap()
        .insert("deviceId".into(), Value::String(generated.clone()));
    save_config_locked(state, &cfg);
    generated
}

fn build_pc_cookies(
    cookie_jar: &HashMap<String, String>,
    device_id: &str,
    custom_cookies: Option<&HashMap<String, String>>,
) -> HashMap<String, String> {
    let effective_device_id = cookie_jar
        .get("deviceId")
        .filter(|s| !s.is_empty())
        .map(String::as_str)
        .unwrap_or(if device_id.is_empty() {
            PC_DEFAULT_DEVICE_ID
        } else {
            device_id
        });
    let mut merged = HashMap::new();
    merged.insert("__remember_me".into(), "true".into());
    merged.insert("deviceId".into(), effective_device_id.into());
    merged.insert("osver".into(), PC_OS_VER.into());
    merged.insert("appver".into(), PC_APP_VER_WEAPI.into());
    merged.insert("channel".into(), "netease".into());
    merged.insert("ntes_kaola_ad".into(), "1".into());
    merged.insert("NMTID".into(), PC_DEFAULT_NMTID.into());
    merged.insert("WEVNSM".into(), "1.0.0".into());
    merged.insert("WNMCID".into(), PC_DEFAULT_WNMCID.into());
    merged.insert("os".into(), "pc".into());
    for (k, v) in cookie_jar {
        merged.insert(k.clone(), v.clone());
    }
    if let Some(custom) = custom_cookies {
        for (k, v) in custom {
            merged.insert(k.clone(), v.clone());
        }
    }
    if merged.contains_key("MUSIC_U") && merged.get("MUSIC_U").is_some_and(|s| !s.is_empty()) {
        merged.remove("MUSIC_A");
    }
    merged
}

fn cookie_header_string(map: &HashMap<String, String>) -> String {
    map.iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ")
}

fn apply_set_cookies_to_map(
    jar: &mut HashMap<String, String>,
    headers: &reqwest::header::HeaderMap,
    only_if_changed: bool,
) -> bool {
    let set_cookies: Vec<&str> = headers
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .collect();
    if set_cookies.is_empty() {
        return false;
    }
    let mut changed = false;
    for raw in set_cookies {
        let first_part = raw.split(';').next().unwrap_or("");
        if let Some(eq) = first_part.find('=') {
            if eq > 0 {
                let name = first_part[..eq].trim();
                let val = first_part[eq + 1..].trim();
                if !val.is_empty()
                    && (!only_if_changed || jar.get(name).map(String::as_str) != Some(val))
                {
                    jar.insert(name.to_string(), val.to_string());
                    changed = true;
                }
            }
        }
    }
    changed
}

pub(crate) fn persist_set_cookies_pub(
    state: &AppState,
    headers: &reqwest::header::HeaderMap,
    only_if_changed: bool,
) {
    persist_set_cookies(state, headers, only_if_changed);
}

pub(crate) fn build_pc_eapi_header_and_cookies(
    state: &AppState,
    anti_cheat_token: &str,
) -> (serde_json::Map<String, Value>, String) {
    let jar_snapshot = state.cookies.lock().unwrap().clone();
    let device_id = jar_snapshot
        .get("deviceId")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| get_or_create_device_id(state));
    let pc_req_id = format!("{}", 10_000_000 + (rand::thread_rng().next_u32() % 90_000_000));
    let mut eapi_header = serde_json::Map::new();
    eapi_header.insert("os".into(), json!("pc"));
    eapi_header.insert("appver".into(), json!(PC_APP_VER_EAPI));
    eapi_header.insert("deviceId".into(), json!(device_id));
    eapi_header.insert("requestId".into(), json!(pc_req_id));
    eapi_header.insert("clientSign".into(), json!(PC_CLIENT_SIGN));
    eapi_header.insert("osver".into(), json!(PC_OS_VER));
    eapi_header.insert("Nm-GCore-Status".into(), json!("1"));
    if !anti_cheat_token.is_empty() {
        eapi_header.insert("X-antiCheatToken".into(), json!(anti_cheat_token));
    }
    if let Some(u) = jar_snapshot.get("MUSIC_U").filter(|s| !s.is_empty()) {
        eapi_header.insert("MUSIC_U".into(), json!(u));
    }
    if let Some(c) = jar_snapshot.get("__csrf").filter(|s| !s.is_empty()) {
        eapi_header.insert("__csrf".into(), json!(c));
    }
    let mut custom = HashMap::new();
    custom.insert("os".into(), "pc".into());
    custom.insert("appver".into(), PC_APP_VER_EAPI.into());
    custom.insert("osver".into(), PC_OS_VER.into());
    custom.insert("deviceId".into(), device_id.clone());
    let cookie_header =
        cookie_header_string(&build_pc_cookies(&jar_snapshot, &device_id, Some(&custom)));
    (eapi_header, cookie_header)
}

fn persist_set_cookies(state: &AppState, headers: &reqwest::header::HeaderMap, only_if_changed: bool) {
    let mut jar = state.cookies.lock().unwrap();
    let changed = apply_set_cookies_to_map(&mut jar, headers, only_if_changed);
    if changed || (!only_if_changed && headers.get(reqwest::header::SET_COOKIE).is_some()) {
        save_cookies_map(&state.data_dir, &jar);
    }
}

fn encrypt_eapi_params(api_path: &str, data: &Value) -> String {
    let text = serde_json::to_string(data).unwrap_or_else(|_| "{}".into());
    let message = format!("nobody{api_path}use{text}md5forencrypt");
    let digest = hex::encode(Md5::digest(message.as_bytes()));
    let raw = format!("{api_path}-36cd479b6b5-{text}-36cd479b6b5-{digest}");
    let encrypted = Aes128EcbEnc::new(EAPI_KEY.into())
        .encrypt_padded_vec_mut::<Pkcs7>(raw.as_bytes());
    let hex_upper = hex::encode_upper(encrypted);
    let encoded = utf8_percent_encode(&hex_upper, NON_ALPHANUMERIC);
    format!("params={encoded}")
}

const MAX_SAVED_ACCOUNTS: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedAccount {
    user_id: i64,
    nickname: String,
    avatar_url: String,
    music_u: String,
    #[serde(default)]
    csrf: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccountSummary {
    pub user_id: i64,
    pub nickname: String,
    pub avatar_url: String,
    pub active: bool,
}

fn load_saved_accounts(dir: &std::path::Path) -> Vec<SavedAccount> {
    let path = dir.join(SAVED_ACCOUNTS_FILE);
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<SavedAccount>>(&text).unwrap_or_default()
}

fn save_saved_accounts(dir: &std::path::Path, accounts: &[SavedAccount]) {
    let _ = std::fs::create_dir_all(dir);
    let path = dir.join(SAVED_ACCOUNTS_FILE);
    if let Ok(text) = serde_json::to_string_pretty(accounts) {
        let _ = std::fs::write(path, text);
    }
}

fn upsert_saved_account_entry(
    accounts: &mut Vec<SavedAccount>,
    user_id: i64,
    nickname: &str,
    avatar_url: &str,
    cookies: &HashMap<String, String>,
) -> bool {
    if user_id <= 0 {
        return false;
    }
    let Some(music_u) = cookies
        .get("MUSIC_U")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    else {
        return false;
    };
    let csrf = cookies
        .get("__csrf")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    accounts.retain(|item| item.user_id != user_id);
    accounts.insert(
        0,
        SavedAccount {
            user_id,
            nickname: nickname.trim().to_string(),
            avatar_url: avatar_url.trim().to_string(),
            music_u: music_u.to_string(),
            csrf,
        },
    );
    accounts.truncate(MAX_SAVED_ACCOUNTS);
    true
}

fn saved_account_summaries(
    accounts: &[SavedAccount],
    active_music_u: Option<&str>,
) -> Vec<SavedAccountSummary> {
    accounts
        .iter()
        .map(|item| SavedAccountSummary {
            user_id: item.user_id,
            nickname: item.nickname.clone(),
            avatar_url: item.avatar_url.clone(),
            active: active_music_u.is_some_and(|cur| !cur.is_empty() && cur == item.music_u),
        })
        .collect()
}

fn apply_saved_account_cookies(jar: &mut HashMap<String, String>, entry: &SavedAccount) {
    let device_id = jar.get("deviceId").filter(|s| !s.is_empty()).cloned();
    jar.clear();
    if let Some(id) = device_id {
        jar.insert("deviceId".into(), id);
    }
    jar.insert("MUSIC_U".into(), entry.music_u.clone());
    if let Some(ref token) = entry.csrf {
        if !token.is_empty() {
            jar.insert("__csrf".into(), token.clone());
        }
    }
    jar.remove("MUSIC_A");
}

#[tauri::command]
pub fn netease_list_saved_accounts(state: State<'_, AppState>) -> Vec<SavedAccountSummary> {
    let jar = state.cookies.lock().unwrap();
    let accounts = load_saved_accounts(&state.data_dir);
    saved_account_summaries(&accounts, jar.get("MUSIC_U").map(String::as_str))
}

#[tauri::command]
pub fn netease_save_current_account(
    state: State<'_, AppState>,
    user_id: i64,
    nickname: String,
    avatar_url: String,
) -> Vec<SavedAccountSummary> {
    let jar = state.cookies.lock().unwrap();
    let mut accounts = load_saved_accounts(&state.data_dir);
    if upsert_saved_account_entry(&mut accounts, user_id, &nickname, &avatar_url, &jar) {
        save_saved_accounts(&state.data_dir, &accounts);
    }
    saved_account_summaries(&accounts, jar.get("MUSIC_U").map(String::as_str))
}

#[tauri::command]
pub fn netease_switch_account(state: State<'_, AppState>, user_id: i64) -> Result<bool, String> {
    let mut jar = state.cookies.lock().unwrap();
    let accounts = load_saved_accounts(&state.data_dir);
    let entry = accounts
        .iter()
        .find(|item| item.user_id == user_id)
        .ok_or_else(|| "未找到该账号的本地会话，请重新登录".to_string())?;
    apply_saved_account_cookies(&mut jar, entry);
    save_cookies_map(&state.data_dir, &jar);
    Ok(true)
}

#[tauri::command]
pub fn netease_remove_saved_account(
    state: State<'_, AppState>,
    user_id: i64,
) -> Vec<SavedAccountSummary> {
    let jar = state.cookies.lock().unwrap();
    let mut accounts = load_saved_accounts(&state.data_dir);
    let before = accounts.len();
    accounts.retain(|item| item.user_id != user_id);
    if accounts.len() != before {
        save_saved_accounts(&state.data_dir, &accounts);
    }
    saved_account_summaries(&accounts, jar.get("MUSIC_U").map(String::as_str))
}

#[tauri::command]
pub fn netease_clear_cookies(state: State<'_, AppState>) -> bool {
    let mut jar = state.cookies.lock().unwrap();
    jar.clear();
    save_cookies_map(&state.data_dir, &jar);
    true
}

#[tauri::command]
pub fn netease_get_csrf(state: State<'_, AppState>) -> String {
    state
        .cookies
        .lock()
        .unwrap()
        .get("__csrf")
        .cloned()
        .unwrap_or_default()
}

pub fn format_exported_cookie(jar: &HashMap<String, String>) -> Result<String, String> {
    let music = jar
        .get("MUSIC_U")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "当前未登录，无法导出 Cookie".to_string())?;
    let mut parts = vec![format!("MUSIC_U={music}")];
    if let Some(csrf) = jar.get("__csrf").map(|s| s.trim()).filter(|s| !s.is_empty()) {
        parts.push(format!("__csrf={csrf}"));
    }
    Ok(parts.join("; "))
}

fn parse_user_cookie_input(raw: &str) -> Result<(String, Option<String>), String> {
    let err = || "请输入有效的 MUSIC_U 或导出的 Cookie".to_string();
    let mut text = raw.trim();
    if text.len() >= 7 && text.as_bytes()[..7].eq_ignore_ascii_case(b"cookie:") {
        text = text[7..].trim();
    }
    if text.is_empty() || text.chars().any(|c| c.is_control()) {
        return Err(err());
    }

    let has_music_pair = text
        .split(';')
        .any(|part| part.trim_start().starts_with("MUSIC_U="));

    let mut music = String::new();
    let mut csrf = String::new();
    if has_music_pair {
        for part in text.split(';') {
            if let Some(eq) = part.find('=') {
                if eq > 0 {
                    let k = part[..eq].trim();
                    let v = part[eq + 1..].trim();
                    if k == "MUSIC_U" {
                        music = v.to_string();
                    } else if k == "__csrf" {
                        csrf = v.to_string();
                    }
                }
            }
        }
    } else {
        music = text.to_string();
    }

    let music_ok = (16..=3500).contains(&music.len())
        && music
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'+' | b'/' | b'=' | b'-'));
    if !music_ok {
        return Err(err());
    }

    if !csrf.is_empty() {
        let csrf_ok = csrf.len() <= 128
            && csrf
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'));
        if !csrf_ok {
            return Err(err());
        }
        Ok((music, Some(csrf)))
    } else {
        Ok((music, None))
    }
}

fn validate_cookie_account_response(data: &Value) -> Result<(), String> {
    let code = data.get("code").and_then(|v| v.as_i64());
    if code == Some(-462) {
        return Err("触发网易云安全验证（-462），请改用扫码登录".to_string());
    }
    let has_user_id = data
        .get("profile")
        .and_then(|p| p.get("userId"))
        .is_some_and(|id| {
            id.as_i64().is_some_and(|n| n > 0) || id.as_u64().is_some_and(|n| n > 0)
        });
    if code != Some(200) || !has_user_id {
        return Err("Cookie 无效或已过期，请重新导出".to_string());
    }
    Ok(())
}

fn apply_verified_cookie_jar(
    jar: &mut HashMap<String, String>,
    music: &str,
    csrf: Option<&str>,
    headers: &reqwest::header::HeaderMap,
) {
    let device_id = jar.get("deviceId").filter(|s| !s.is_empty()).cloned();
    jar.clear();
    if let Some(id) = device_id {
        jar.insert("deviceId".into(), id);
    }
    jar.insert("MUSIC_U".into(), music.to_string());
    if let Some(token) = csrf.filter(|s| !s.is_empty()) {
        jar.insert("__csrf".into(), token.to_string());
    }
    apply_set_cookies_to_map(jar, headers, false);
    jar.remove("MUSIC_A");
}

fn extract_login_cookies_from_pairs(pairs: &[(String, String)]) -> Option<(String, Option<String>)> {
    let mut music: Option<&str> = None;
    let mut csrf: Option<&str> = None;
    for (name, val) in pairs {
        let trimmed = val.trim();
        if trimmed.is_empty() {
            continue;
        }
        if name == "MUSIC_U" {
            music = Some(trimmed);
        } else if name == "__csrf" {
            csrf = Some(trimmed);
        }
    }
    let music_val = music?;
    let combined = match csrf {
        Some(c) => format!("MUSIC_U={music_val}; __csrf={c}"),
        None => format!("MUSIC_U={music_val}"),
    };
    parse_user_cookie_input(&combined).ok()
}

fn emit_web_login_state(app: &AppHandle, status: &str, message: Option<&str>) {
    let payload = match message {
        Some(msg) => json!({ "status": status, "message": msg }),
        None => json!({ "status": status }),
    };
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("netease:web-login-state", payload);
    }
}

async fn verify_and_persist_cookie(
    state: &AppState,
    music: &str,
    csrf: Option<&str>,
    account_url: &str,
    body: String,
) -> Result<Value, String> {
    let device_id = get_or_create_device_id(state);
    let empty_jar = HashMap::new();
    let mut candidate = HashMap::new();
    candidate.insert("MUSIC_U".into(), music.to_string());
    if let Some(token) = csrf {
        candidate.insert("__csrf".into(), token.to_string());
    }
    let cookie_header =
        cookie_header_string(&build_pc_cookies(&empty_jar, &device_id, Some(&candidate)));

    let client = state.http.read().unwrap().clone();
    let res = client
        .post(account_url)
        .timeout(Duration::from_secs(12))
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Origin", "https://music.163.com")
        .header("Referer", "https://music.163.com/")
        .header("Accept", "*/*")
        .header("User-Agent", PC_WEAPI_UA)
        .header("Cookie", cookie_header)
        .body(body)
        .send()
        .await
        .map_err(|_| "连接网易云失败，请稍后重试".to_string())?;

    if !res.status().is_success() {
        return Err(format!("验证请求失败: {}", res.status()));
    }
    let headers = res.headers().clone();
    let data = res
        .json::<Value>()
        .await
        .map_err(|_| "解析账号响应失败，请稍后重试".to_string())?;
    validate_cookie_account_response(&data)?;

    let mut jar = state.cookies.lock().unwrap();
    apply_verified_cookie_jar(&mut jar, music, csrf, &headers);
    save_cookies_map(&state.data_dir, &jar);
    Ok(data)
}

pub(crate) async fn verify_and_persist_cookie_with_meta(
    state: &AppState,
    music: &str,
    csrf: Option<&str>,
    music_r_u: Option<&str>,
    device_id_override: Option<&str>,
) -> Result<Value, String> {
    let data = verify_and_persist_cookie(
        state,
        music,
        csrf,
        NETEASE_ACCOUNT_API_URL,
        String::new(),
    )
    .await?;
    let mut jar = state.cookies.lock().unwrap();
    let mut changed = false;
    if let Some(ru) = music_r_u.filter(|s| !s.is_empty()) {
        jar.insert("MUSIC_R_U".into(), ru.to_string());
        changed = true;
    }
    if let Some(dev) = device_id_override.filter(|s| !s.is_empty()) {
        jar.insert("deviceId".into(), dev.to_string());
        changed = true;
    }
    if changed {
        save_cookies_map(&state.data_dir, &jar);
    }
    Ok(data)
}

#[tauri::command]
pub async fn netease_refresh_login_token(state: State<'_, AppState>) -> Result<bool, String> {
    let has_login = state
        .cookies
        .lock()
        .unwrap()
        .get("MUSIC_U")
        .is_some_and(|s| !s.is_empty());
    if !has_login {
        return Ok(false);
    }
    let res = netease_eapi_post_internal(
        &state,
        "interface.music.163.com",
        "/eapi/login/token/refresh",
        json!({}),
        Some(EapiHeaderOverride {
            os: Some("pc".into()),
            ..Default::default()
        }),
    )
    .await?;
    Ok(res.get("code").and_then(Value::as_i64) == Some(200))
}

#[tauri::command]
pub async fn netease_upload_image_nos(
    state: State<'_, AppState>,
    object_key: String,
    nos_token: String,
    mime: String,
    data_base64: String,
) -> Result<bool, String> {
    if object_key.trim().is_empty() || nos_token.trim().is_empty() {
        return Err("缺少 NOS 上传凭证".into());
    }
    let raw_b64 = data_base64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = BASE64
        .decode(raw_b64)
        .map_err(|_| "无效的图片数据".to_string())?;
    let encoded_key = utf8_percent_encode(object_key.trim(), NON_ALPHANUMERIC);
    let url = format!(
        "https://nosup-hz1.127.net/yyimgs/{encoded_key}?offset=0&complete=true&version=1.0"
    );
    let client = state.http.read().unwrap().clone();
    let resp = client
        .post(&url)
        .timeout(Duration::from_secs(20))
        .header("x-nos-token", nos_token.trim())
        .header("Content-Type", if mime.trim().is_empty() { "image/jpeg" } else { mime.trim() })
        .body(bytes)
        .send()
        .await
        .map_err(|e| format!("上传图片失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("图片上传失败: HTTP {}", resp.status()));
    }
    Ok(true)
}

#[tauri::command]
pub fn netease_export_cookie(state: State<'_, AppState>) -> Result<String, String> {
    let jar = state.cookies.lock().unwrap();
    format_exported_cookie(&jar)
}

#[tauri::command]
pub async fn netease_import_cookie(
    state: State<'_, AppState>,
    cookie: String,
    body: String,
) -> Result<Value, String> {
    let (music, csrf) = parse_user_cookie_input(&cookie)?;
    let url = match csrf.as_deref() {
        Some(token) => format!(
            "https://music.163.com/weapi/w/nuser/account/get?csrf_token={}",
            utf8_percent_encode(token, NON_ALPHANUMERIC)
        ),
        None => "https://music.163.com/weapi/w/nuser/account/get".to_string(),
    };
    verify_and_persist_cookie(&state, &music, csrf.as_deref(), &url, body).await
}

#[tauri::command]
pub async fn netease_open_web_login(app: AppHandle) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window(NETEASE_LOGIN_WINDOW_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(false);
    }

    let login_url = url::Url::parse(NETEASE_LOGIN_URL)
        .map_err(|_| "无效的登录地址".to_string())?;
    let cookie_url = url::Url::parse(NETEASE_COOKIE_URL)
        .map_err(|_| "无效的 Cookie 地址".to_string())?;
    let browser_args = app.state::<AppState>().startup_browser_args.clone();

    let login_win = WebviewWindowBuilder::new(
        &app,
        NETEASE_LOGIN_WINDOW_LABEL,
        WebviewUrl::External(login_url),
    )
    .title("登录网易云音乐 — 完成后自动关闭")
    .inner_size(980.0, 720.0)
    .min_inner_size(760.0, 560.0)
    .center()
    .resizable(true)
    .incognito(true)
    .additional_browser_args(&browser_args)
    .build()
    .map_err(|err| format!("无法打开网易云登录窗口：{err}"))?;

    let finished = Arc::new(AtomicBool::new(false));
    let finished_ev = Arc::clone(&finished);
    let app_ev = app.clone();
    login_win.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) && !finished_ev.swap(true, Ordering::SeqCst) {
            emit_web_login_state(&app_ev, "cancelled", None);
        }
    });

    emit_web_login_state(&app, "waiting", None);

    let app_task = app.clone();
    let finished_task = Arc::clone(&finished);
    tauri::async_runtime::spawn(async move {
        let mut last_failed_music: Option<String> = None;
        for _ in 0..667 {
            tokio::time::sleep(Duration::from_millis(900)).await;
            if finished_task.load(Ordering::SeqCst) {
                return;
            }
            let Some(win) = app_task.get_webview_window(NETEASE_LOGIN_WINDOW_LABEL) else {
                return;
            };
            let target_url = cookie_url.clone();
            let cookies_res = tauri::async_runtime::spawn_blocking(move || {
                win.cookies_for_url(target_url).map(|list| {
                    list.into_iter()
                        .map(|c| (c.name().to_string(), c.value().to_string()))
                        .collect::<Vec<_>>()
                })
            })
            .await;
            let pairs = match cookies_res {
                Ok(Ok(list)) => list,
                _ => continue,
            };
            let Some((music, csrf)) = extract_login_cookies_from_pairs(&pairs) else {
                continue;
            };
            if last_failed_music.as_deref() == Some(music.as_str()) {
                continue;
            }
            emit_web_login_state(&app_task, "verifying", None);
            let verify_res = verify_and_persist_cookie(
                &app_task.state::<AppState>(),
                &music,
                csrf.as_deref(),
                NETEASE_ACCOUNT_API_URL,
                String::new(),
            )
            .await;
            match verify_res {
                Ok(_) => {
                    if !finished_task.swap(true, Ordering::SeqCst) {
                        emit_web_login_state(&app_task, "success", None);
                    }
                    if let Some(w) = app_task.get_webview_window(NETEASE_LOGIN_WINDOW_LABEL) {
                        let _ = w.close();
                    }
                    return;
                }
                Err(msg) => {
                    last_failed_music = Some(music);
                    emit_web_login_state(&app_task, "error", Some(&msg));
                }
            }
        }
        if !finished_task.swap(true, Ordering::SeqCst) {
            emit_web_login_state(&app_task, "error", Some("网页登录已超时，请重试"));
        }
        if let Some(w) = app_task.get_webview_window(NETEASE_LOGIN_WINDOW_LABEL) {
            let _ = w.close();
        }
    });

    Ok(true)
}

fn persist_qr_cookie_fallback(state: &AppState, api_path: &str, data: &Value) {
    let base_path = api_path.split('?').next().unwrap_or(api_path);
    if base_path != "/weapi/login/qrcode/client/login"
        || data.get("code").and_then(|v| v.as_i64()) != Some(803)
    {
        return;
    }
    let Some(raw_cookie) = data.get("cookie").and_then(|v| v.as_str()) else {
        return;
    };
    let mut jar = state.cookies.lock().unwrap();
    if jar.get("MUSIC_U").is_some_and(|v| !v.is_empty()) {
        return;
    }
    if apply_cookie_string_fallback(&mut jar, raw_cookie) {
        save_cookies_map(&state.data_dir, &jar);
    }
}

fn apply_cookie_string_fallback(jar: &mut HashMap<String, String>, raw_cookie: &str) -> bool {
    let Ok((music, csrf)) = parse_user_cookie_input(raw_cookie) else {
        return false;
    };
    jar.insert("MUSIC_U".into(), music);
    if let Some(token) = csrf {
        jar.insert("__csrf".into(), token);
    }
    jar.remove("MUSIC_A");
    true
}

#[tauri::command]
pub async fn netease_post(
    state: State<'_, AppState>,
    api_path: String,
    body: String,
    custom_cookies: Option<HashMap<String, String>>,
) -> Result<Value, String> {
    let use_pc_profile = custom_cookies
        .as_ref()
        .and_then(|c| c.get("os"))
        .map(String::as_str)
        == Some("pc");

    let jar_snapshot = state.cookies.lock().unwrap().clone();
    let device_id = get_or_create_device_id(&state);
    let merged = if use_pc_profile {
        build_pc_cookies(&jar_snapshot, &device_id, custom_cookies.as_ref())
    } else {
        let mut m = jar_snapshot;
        m.insert("os".into(), "android".into());
        m.insert("appver".into(), "9.2.70".into());
        if let Some(custom) = custom_cookies {
            for (k, v) in custom {
                m.insert(k, v);
            }
        }
        m
    };
    let cookie_header = cookie_header_string(&merged);

    let client = state.http.read().unwrap().clone();
    let url = format!("https://music.163.com{api_path}");
    let mut req = client
        .post(&url)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Referer", "https://music.163.com")
        .header("Cookie", cookie_header)
        .body(body);

    if use_pc_profile {
        req = req
            .header("Accept", "*/*")
            .header("User-Agent", PC_WEAPI_UA);
    } else {
        req = req
            .header("Origin", "https://music.163.com")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            );
    }

    let res = req.send().await.map_err(|e| e.to_string())?;
    persist_set_cookies(&state, res.headers(), false);

    if !res.status().is_success() {
        return Err(format!("API 请求失败 ({api_path}): {}", res.status()));
    }
    let data = res.json::<Value>().await.map_err(|e| e.to_string())?;
    persist_qr_cookie_fallback(&state, &api_path, &data);
    Ok(data)
}

pub async fn netease_eapi_post_internal(
    state: &AppState,
    host: &str,
    api_path: &str,
    payload: Value,
    header_override: Option<EapiHeaderOverride>,
) -> Result<Value, String> {
    let target_host = if ALLOWED_EAPI_HOSTS.contains(&host) {
        host
    } else {
        "clientlog3.music.163.com"
    };
    let sign_path = if let Some(rest) = api_path.strip_prefix("/eapi/") {
        format!("/api/{rest}")
    } else {
        api_path.to_string()
    };
    let req_path = if let Some(rest) = sign_path.strip_prefix("/api/") {
        format!("/eapi/{rest}")
    } else {
        sign_path.clone()
    };

    let jar_snapshot = state.cookies.lock().unwrap().clone();
    let device_id = jar_snapshot
        .get("deviceId")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| get_or_create_device_id(state));
    let now_s = (now_ms() / 1000).to_string();
    let now_sec: String = now_s.chars().take(10).collect();
    let rand_suffix = format!("{:04}", rand::thread_rng().next_u32() % 1000);

    let ov = header_override.unwrap_or_default();
    let os_val = ov.os.unwrap_or_else(|| "osx".into());
    let is_pc_eapi = os_val == "pc";
    let appver_val = ov
        .appver
        .unwrap_or_else(|| if is_pc_eapi { PC_APP_VER_EAPI } else { "3.1.10.5100" }.into());
    let osver_val = ov
        .osver
        .unwrap_or_else(|| if is_pc_eapi { PC_OS_VER } else { "15.5" }.into());
    let anti_cheat_token = if ov.use_watchman.unwrap_or(false) {
        generate_watchman_token()
    } else {
        ov.check_token.unwrap_or_default()
    };

    let base_payload = payload.as_object().cloned().unwrap_or_default();

    let (body, req_headers) = if is_pc_eapi {
        let pc_req_id = format!("{}", 10_000_000 + (rand::thread_rng().next_u32() % 90_000_000));
        let mut eapi_header = serde_json::Map::new();
        eapi_header.insert("os".into(), json!("pc"));
        eapi_header.insert("appver".into(), json!(appver_val));
        eapi_header.insert("deviceId".into(), json!(device_id));
        eapi_header.insert("requestId".into(), json!(pc_req_id));
        eapi_header.insert("clientSign".into(), json!(PC_CLIENT_SIGN));
        eapi_header.insert("osver".into(), json!(osver_val));
        eapi_header.insert("Nm-GCore-Status".into(), json!("1"));
        if !anti_cheat_token.is_empty() {
            eapi_header.insert("X-antiCheatToken".into(), json!(anti_cheat_token));
        }
        if let Some(u) = jar_snapshot.get("MUSIC_U").filter(|s| !s.is_empty()) {
            eapi_header.insert("MUSIC_U".into(), json!(u));
        }
        if let Some(c) = jar_snapshot.get("__csrf").filter(|s| !s.is_empty()) {
            eapi_header.insert("__csrf".into(), json!(c));
        }

        let mut custom = HashMap::new();
        custom.insert("os".into(), "pc".into());
        custom.insert("appver".into(), appver_val.clone());
        custom.insert("osver".into(), osver_val.clone());
        custom.insert("deviceId".into(), device_id.clone());
        let cookie_header = cookie_header_string(&build_pc_cookies(&jar_snapshot, &device_id, Some(&custom)));

        let mut enc_payload = base_payload;
        if !anti_cheat_token.is_empty() {
            enc_payload.insert("checkToken".into(), json!(anti_cheat_token));
        }
        enc_payload.insert("e_r".into(), json!(false));
        enc_payload.insert("https".into(), json!("true"));
        enc_payload.insert("header".into(), Value::Object(eapi_header));
        let body = encrypt_eapi_params(&sign_path, &Value::Object(enc_payload));

        let mut headers = vec![
            ("Accept", "*/*".to_string()),
            ("Content-Type", "application/x-www-form-urlencoded".to_string()),
            ("Origin", "orpheus://orpheus".to_string()),
            (
                "MConfig-Info",
                format!(r#"{{"IuRPVVmc3WWul9fT":{{"version":401408,"appver":"{appver_val}"}}}}"#),
            ),
            ("MG-Product-Name", "music".to_string()),
            ("Nm-GCore-Status", "1".to_string()),
            ("Cookie", cookie_header),
            (
                "User-Agent",
                format!(
                    "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/{appver_val}"
                ),
            ),
        ];
        if !anti_cheat_token.is_empty() {
            headers.push(("X-antiCheatToken", anti_cheat_token));
        }
        (body, headers)
    } else {
        let mut eapi_header = serde_json::Map::new();
        eapi_header.insert("osver".into(), json!(osver_val));
        eapi_header.insert("deviceId".into(), json!(device_id));
        eapi_header.insert("os".into(), json!(os_val));
        eapi_header.insert("appver".into(), json!(appver_val));
        eapi_header.insert("versioncode".into(), json!("140"));
        eapi_header.insert("mobilename".into(), json!(""));
        eapi_header.insert("buildver".into(), json!(now_sec));
        eapi_header.insert("resolution".into(), json!("1920x1080"));
        eapi_header.insert(
            "__csrf".into(),
            json!(jar_snapshot.get("__csrf").cloned().unwrap_or_default()),
        );
        eapi_header.insert("channel".into(), json!("netease"));
        eapi_header.insert("requestId".into(), json!(format!("{}_{}", now_ms(), rand_suffix)));
        if let Some(u) = jar_snapshot.get("MUSIC_U").filter(|s| !s.is_empty()) {
            eapi_header.insert("MUSIC_U".into(), json!(u));
        }
        if let Some(n) = jar_snapshot.get("NMTID").filter(|s| !s.is_empty()) {
            eapi_header.insert("NMTID".into(), json!(n));
        }
        if !anti_cheat_token.is_empty() {
            eapi_header.insert("X-antiCheatToken".into(), json!(anti_cheat_token));
        }

        let mut merged = jar_snapshot;
        merged.insert("deviceId".into(), device_id);
        merged.insert("os".into(), os_val.clone());
        merged.insert("appver".into(), appver_val.clone());
        merged.insert("osver".into(), osver_val.clone());
        merged.insert("channel".into(), "netease".into());
        let cookie_header = cookie_header_string(&merged);

        let mut enc_payload = base_payload;
        enc_payload.insert("e_r".into(), json!(false));
        enc_payload.insert(
            "header".into(),
            Value::String(Value::Object(eapi_header).to_string()),
        );
        let body = encrypt_eapi_params(&sign_path, &Value::Object(enc_payload));

        let ua = if os_val == "android" {
            format!("NeteaseMusic/{appver_val} (Android {osver_val})")
        } else {
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NeteaseMusic/3.1.10.5100".into()
        };

        let mut headers = vec![
            ("Content-Type", "application/x-www-form-urlencoded".to_string()),
            ("Referer", "https://music.163.com".to_string()),
            ("Cookie", cookie_header),
            ("User-Agent", ua),
        ];
        if !anti_cheat_token.is_empty() {
            headers.push(("X-antiCheatToken", anti_cheat_token));
        }
        (body, headers)
    };

    let client = state.http.read().unwrap().clone();
    let url = format!("https://{target_host}{req_path}");
    let mut req = client.post(&url).body(body);
    for (k, v) in req_headers {
        req = req.header(k, v);
    }

    let res = req.send().await.map_err(|e| e.to_string())?;
    persist_set_cookies(state, res.headers(), true);

    if !res.status().is_success() {
        return Err(format!("EAPI 请求失败 ({req_path}): {}", res.status()));
    }
    res.json::<Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn netease_eapi_post(
    state: State<'_, AppState>,
    host: String,
    api_path: String,
    payload: Option<Value>,
    header_override: Option<EapiHeaderOverride>,
) -> Result<Value, String> {
    netease_eapi_post_internal(
        &state,
        &host,
        &api_path,
        payload.unwrap_or_else(|| json!({})),
        header_override,
    )
    .await
}

#[tauri::command]
pub async fn netease_get_check_token(state: State<'_, AppState>) -> Result<String, String> {
    let client = state.http.read().unwrap().clone();
    let res = match client
        .get("https://ac.dun.163yun.com/v3/b?pn=YD00000558929251")
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(String::new()),
    };
    let text = res.text().await.unwrap_or_default();
    if let Some(start) = text.find("null([") {
        let rest = &text[start + 6..];
        if let Some(rest2) = rest.strip_prefix("200,") {
            if let Some(q1) = rest2.find('"') {
                let after = &rest2[q1 + 1..];
                if let Some(q2) = after.find('"') {
                    return Ok(after[..q2].to_string());
                }
            }
        }
    }
    Ok(String::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypts_eapi_params_and_generates_watchman_token() {
        let params = encrypt_eapi_params("/api/song/detail", &json!({ "id": 123 }));
        assert!(params.starts_with("params="));
        assert!(params.len() > 20);
        let token = generate_watchman_token();
        assert!(!token.is_empty());
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn formats_exported_cookie_requires_music_u() {
        let mut jar = HashMap::new();
        assert!(format_exported_cookie(&jar).is_err());
        jar.insert("MUSIC_U".into(), "abc123".into());
        assert_eq!(format_exported_cookie(&jar).unwrap(), "MUSIC_U=abc123");
        jar.insert("__csrf".into(), "tok456".into());
        assert_eq!(
            format_exported_cookie(&jar).unwrap(),
            "MUSIC_U=abc123; __csrf=tok456"
        );
    }

    #[test]
    fn parses_and_validates_user_cookie_input() {
        let token = "A1B2C3D4E5F6G7H8I9J0";
        assert_eq!(
            parse_user_cookie_input(token).unwrap(),
            (token.to_string(), None)
        );
        assert_eq!(
            parse_user_cookie_input(&format!("  Cookie: MUSIC_U={token}; other=ignored; __csrf=cs_rf-1.2  "))
                .unwrap(),
            (token.to_string(), Some("cs_rf-1.2".to_string()))
        );
        assert_eq!(
            parse_user_cookie_input(&format!("MUSIC_U={token}; __csrf=")).unwrap(),
            (token.to_string(), None)
        );
        assert!(parse_user_cookie_input("").is_err());
        assert!(parse_user_cookie_input("short_val").is_err());
        assert!(parse_user_cookie_input("foo=bar; baz=qux1234567890123456").is_err());
        assert!(parse_user_cookie_input(&format!("MUSIC_U={token}\r\nX-Injected: 1")).is_err());
        assert!(parse_user_cookie_input(&format!("MUSIC_U={token}; __csrf=bad!token")).is_err());
        assert!(parse_user_cookie_input(&format!("MUSIC_U={token}; __csrf=bad csrf")).is_err());
    }

    #[test]
    fn validates_account_response_and_commits_cookie_jar() {
        assert!(validate_cookie_account_response(&json!({ "code": -462 })).is_err());
        assert!(validate_cookie_account_response(&json!({ "code": 301 })).is_err());
        assert!(validate_cookie_account_response(&json!({ "code": 200, "profile": null })).is_err());
        assert!(validate_cookie_account_response(&json!({ "code": 200, "profile": { "userId": 0 } })).is_err());
        assert!(validate_cookie_account_response(&json!({ "code": 200, "profile": { "userId": 12345 } })).is_ok());

        let mut jar = HashMap::new();
        jar.insert("deviceId".into(), "DEV01".into());
        jar.insert("MUSIC_A".into(), "guest".into());
        jar.insert("OLD_COOKIE".into(), "stale".into());

        let mut headers = reqwest::header::HeaderMap::new();
        headers.append(
            reqwest::header::SET_COOKIE,
            "__csrf=fresh_csrf; Path=/".parse().unwrap(),
        );
        headers.append(
            reqwest::header::SET_COOKIE,
            "MUSIC_U=; Path=/".parse().unwrap(),
        );
        headers.append(
            reqwest::header::SET_COOKIE,
            "MUSIC_A=guest2; Path=/".parse().unwrap(),
        );

        apply_verified_cookie_jar(&mut jar, "A1B2C3D4E5F6G7H8", None, &headers);
        assert_eq!(jar.get("deviceId").map(String::as_str), Some("DEV01"));
        assert_eq!(jar.get("MUSIC_U").map(String::as_str), Some("A1B2C3D4E5F6G7H8"));
        assert_eq!(jar.get("__csrf").map(String::as_str), Some("fresh_csrf"));
        assert!(!jar.contains_key("MUSIC_A"));
        assert!(!jar.contains_key("OLD_COOKIE"));
    }

    #[test]
    fn extracts_login_cookies_from_webview_pairs() {
        let token = "A1B2C3D4E5F6G7H8I9J0";
        assert_eq!(
            extract_login_cookies_from_pairs(&[
                ("MUSIC_A".into(), "guest12345678901234".into()),
                ("NMTID".into(), "other".into()),
            ]),
            None
        );
        assert_eq!(
            extract_login_cookies_from_pairs(&[
                ("MUSIC_A".into(), "guest".into()),
                ("MUSIC_U".into(), token.into()),
                ("__csrf".into(), "abc_123".into()),
            ]),
            Some((token.to_string(), Some("abc_123".to_string())))
        );
        assert_eq!(
            extract_login_cookies_from_pairs(&[
                ("MUSIC_U".into(), token.into()),
                ("__csrf".into(), "   ".into()),
            ]),
            Some((token.to_string(), None))
        );
        assert_eq!(
            extract_login_cookies_from_pairs(&[("MUSIC_U".into(), "short".into())]),
            None
        );
    }

    #[test]
    fn applies_qr_body_cookie_fallback_safely() {
        let token = "A1B2C3D4E5F6G7H8I9J0";
        let mut jar = HashMap::new();
        jar.insert("MUSIC_A".into(), "guest".into());
        assert!(!apply_cookie_string_fallback(&mut jar, "MUSIC_U=short"));
        assert_eq!(jar.get("MUSIC_A").map(String::as_str), Some("guest"));
        assert!(apply_cookie_string_fallback(
            &mut jar,
            &format!("MUSIC_U={token}; Path=/; __csrf=csrf_99")
        ));
        assert_eq!(jar.get("MUSIC_U").map(String::as_str), Some(token));
        assert_eq!(jar.get("__csrf").map(String::as_str), Some("csrf_99"));
        assert!(!jar.contains_key("MUSIC_A"));
    }

    #[test]
    fn manages_saved_accounts_without_exposing_tokens() {
        let mut accounts = Vec::new();
        let mut c1 = HashMap::new();
        c1.insert("MUSIC_U".into(), "token_one_1234567890".into());
        c1.insert("__csrf".into(), "csrf_one".into());
        assert!(upsert_saved_account_entry(&mut accounts, 1001, "Alice", "https://a", &c1));

        let mut c2 = HashMap::new();
        c2.insert("MUSIC_U".into(), "token_two_1234567890".into());
        assert!(upsert_saved_account_entry(&mut accounts, 1002, "Bob", "https://b", &c2));
        assert!(!upsert_saved_account_entry(&mut accounts, 0, "Bad", "", &c2));
        assert!(!upsert_saved_account_entry(&mut accounts, 1003, "NoTok", "", &HashMap::new()));

        let summaries = saved_account_summaries(&accounts, Some("token_one_1234567890"));
        assert_eq!(summaries.len(), 2);
        assert_eq!(summaries[0].user_id, 1002);
        assert!(!summaries[0].active);
        assert_eq!(summaries[1].user_id, 1001);
        assert!(summaries[1].active);

        let serialized = serde_json::to_string(&summaries).unwrap();
        assert!(!serialized.contains("token_one"));
        assert!(!serialized.contains("csrf_one"));

        let mut jar = HashMap::new();
        jar.insert("deviceId".into(), "DEV_KEEP".into());
        jar.insert("MUSIC_A".into(), "guest".into());
        jar.insert("OLD".into(), "stale".into());
        apply_saved_account_cookies(&mut jar, &accounts[1]);
        assert_eq!(jar.get("deviceId").map(String::as_str), Some("DEV_KEEP"));
        assert_eq!(jar.get("MUSIC_U").map(String::as_str), Some("token_one_1234567890"));
        assert_eq!(jar.get("__csrf").map(String::as_str), Some("csrf_one"));
        assert!(!jar.contains_key("MUSIC_A"));
        assert!(!jar.contains_key("OLD"));
    }
}

