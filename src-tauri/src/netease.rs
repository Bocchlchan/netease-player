use crate::config::{save_config_locked, save_cookies_map, AppState};
use aes::Aes128;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use cipher::block_padding::Pkcs7;
use cipher::{BlockEncryptMut, KeyInit};
use md5::{Digest, Md5};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

type Aes128EcbEnc = ecb::Encryptor<Aes128>;

const PC_APP_VER_WEAPI: &str = "2.10.11.201538";
const PC_APP_VER_EAPI: &str = "3.1.44.205670";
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

const ALLOWED_EAPI_HOSTS: &[&str] = &[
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

fn generate_watchman_token() -> String {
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

fn persist_set_cookies(state: &AppState, headers: &reqwest::header::HeaderMap, only_if_changed: bool) {
    let set_cookies: Vec<&str> = headers
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .collect();
    if set_cookies.is_empty() {
        return;
    }
    let mut jar = state.cookies.lock().unwrap();
    let mut changed = false;
    for raw in set_cookies {
        let first_part = raw.split(';').next().unwrap_or("");
        if let Some(eq) = first_part.find('=') {
            if eq > 0 {
                let name = first_part[..eq].trim();
                let val = first_part[eq + 1..].trim();
                if !val.is_empty() && (!only_if_changed || jar.get(name).map(String::as_str) != Some(val)) {
                    jar.insert(name.to_string(), val.to_string());
                    changed = true;
                }
            }
        }
    }
    if !only_if_changed || changed {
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

#[tauri::command]
pub fn netease_export_cookie(state: State<'_, AppState>) -> Result<String, String> {
    let jar = state.cookies.lock().unwrap();
    format_exported_cookie(&jar)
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
    res.json::<Value>().await.map_err(|e| e.to_string())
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
}

