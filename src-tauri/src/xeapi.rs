use crate::config::AppState;
use crate::crypto_util::{aes_gcm_encrypt, hkdf_sha256, x25519_public, x25519_shared};
use crate::netease::{
    build_pc_eapi_header_and_cookies, generate_watchman_token, netease_eapi_post_internal,
    persist_set_cookies_pub, EapiHeaderOverride, PC_APP_VER_EAPI,
};
use aes::Aes128;
use aes::Aes256;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use cipher::block_padding::Pkcs7;
use cipher::{BlockDecryptMut, BlockEncryptMut, KeyInit};
use flate2::read::GzDecoder;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use rand::RngCore;
use serde_json::{json, Value};
use std::io::Read;
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

type Aes128EcbEnc = ecb::Encryptor<Aes128>;
type Aes128EcbDec = ecb::Decryptor<Aes128>;
type Aes256EcbEnc = ecb::Encryptor<Aes256>;

const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const XEAPI_PUBKEY_B64: &str = "g6b/SolRphcwBfaG6H1mkNT9ON7eOcuzr5zCVy+j9kM=";
const XEAPI_VERSION: &str = "3000000010000";
const XEAPI_PC_STATIC_KEY: [u8; 32] = [
    0x87, 0x0e, 0xd6, 0x04, 0x67, 0x39, 0x1d, 0x60, 0x99, 0xce, 0x10, 0x4c, 0xe7, 0x43, 0xf7, 0xa4,
    0x3b, 0xed, 0x9f, 0xf4, 0x73, 0xc4, 0x3c, 0xbe, 0x15, 0x6f, 0xb0, 0xca, 0x02, 0x04, 0xae, 0x7e,
];

#[derive(Default, Clone)]
struct XeapiSession {
    session_id: String,
    session_key: Vec<u8>,
    sk: String,
}

static XEAPI_SESSION: LazyLock<Mutex<XeapiSession>> = LazyLock::new(|| {
    let mut rand_bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut rand_bytes);
    const ALPHA: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let prefix: String = rand_bytes
        .iter()
        .map(|b| ALPHA[(*b as usize) % ALPHA.len()] as char)
        .collect();
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    Mutex::new(XeapiSession {
        session_id: String::new(),
        session_key: Vec::new(),
        sk: format!("{prefix}{now_ms}"),
    })
});

fn xeapi_transform(data: &[u8]) -> Vec<u8> {
    let mut pad = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut pad);
    let masked: Vec<u8> = data
        .iter()
        .enumerate()
        .map(|(i, &b)| b ^ pad[i & 0x0f])
        .collect();
    let encoded = BASE64.encode(masked);
    let rot = if encoded.is_empty() {
        0
    } else {
        ((pad[0] & 0x0f) as usize) % encoded.len()
    };
    let mut out = Vec::with_capacity(16 + encoded.len());
    out.extend_from_slice(&pad);
    out.extend_from_slice(&encoded.as_bytes()[rot..]);
    out.extend_from_slice(&encoded.as_bytes()[..rot]);
    out
}

fn xeapi_ecc_seal(plain: &[u8]) -> Result<Vec<u8>, String> {
    let peer_vec = BASE64
        .decode(XEAPI_PUBKEY_B64)
        .map_err(|_| "XEAPI 公钥无效".to_string())?;
    let peer_pub: [u8; 32] = peer_vec
        .try_into()
        .map_err(|_| "XEAPI 公钥长度无效".to_string())?;
    let mut eph_priv = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut eph_priv);
    let eph_pub = x25519_public(&eph_priv);
    let shared = x25519_shared(&eph_priv, &peer_pub).ok_or_else(|| "X25519 协商失败".to_string())?;
    let gcm_key = hkdf_sha256(&shared, &[], &eph_pub, 16);
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut iv);
    let (ct, tag) = aes_gcm_encrypt(&gcm_key, &iv, &[], plain).ok_or_else(|| "AES-GCM 加密失败".to_string())?;
    let mut out = Vec::with_capacity(32 + 12 + ct.len() + 16);
    out.extend_from_slice(&eph_pub);
    out.extend_from_slice(&iv);
    out.extend_from_slice(&ct);
    out.extend_from_slice(&tag);
    Ok(out)
}

fn encrypt_aes_ecb_var(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    match key.len() {
        16 => Ok(Aes128EcbEnc::new_from_slice(key)
            .map_err(|_| "AES-128 密钥无效".to_string())?
            .encrypt_padded_vec_mut::<Pkcs7>(data)),
        32 => Ok(Aes256EcbEnc::new_from_slice(key)
            .map_err(|_| "AES-256 密钥无效".to_string())?
            .encrypt_padded_vec_mut::<Pkcs7>(data)),
        _ => Err("不支持的 AES 密钥长度".into()),
    }
}

fn xeapi_encrypt_body(form_body: &str, query_string: &str, sess: &XeapiSession) -> Result<String, String> {
    let mut inner = serde_json::Map::new();
    inner.insert("method".into(), json!("POST"));
    inner.insert("body".into(), json!(BASE64.encode(form_body.as_bytes())));
    if !query_string.is_empty() {
        inner.insert("queryString".into(), json!(query_string));
    }
    let inner_str = Value::Object(inner).to_string();

    let (dyn_key, sid) = if !sess.session_id.empty_or_invalid(&sess.session_key) {
        (sess.session_key.clone(), sess.session_id.as_str())
    } else {
        let mut key = vec![0u8; 16];
        rand::thread_rng().fill_bytes(&mut key);
        (key, "")
    };

    let outer_enc = encrypt_aes_ecb_var(&XEAPI_PC_STATIC_KEY, inner_str.as_bytes())?;
    let transformed = xeapi_transform(&outer_enc);
    let cipher_b = encrypt_aes_ecb_var(&dyn_key, &transformed)?;
    let s_plain = format!("{}|pc|{}", BASE64.encode(&dyn_key), sess.sk);
    let cipher_s = xeapi_ecc_seal(s_plain.as_bytes())?;
    let r_plain = format!("{XEAPI_VERSION}|{sid}");
    let cipher_r = encrypt_aes_ecb_var(&XEAPI_PC_STATIC_KEY, r_plain.as_bytes())?;

    let b_b64 = BASE64.encode(cipher_b);
    let s_b64 = BASE64.encode(cipher_s);
    let r_b64 = BASE64.encode(cipher_r);
    let enc_b = utf8_percent_encode(&b_b64, NON_ALPHANUMERIC);
    let enc_s = utf8_percent_encode(&s_b64, NON_ALPHANUMERIC);
    let enc_r = utf8_percent_encode(&r_b64, NON_ALPHANUMERIC);
    Ok(format!("B={enc_b}&S={enc_s}&R={enc_r}"))
}

trait SessionCheck {
    fn empty_or_invalid(&self, key: &[u8]) -> bool;
}

impl SessionCheck for String {
    fn empty_or_invalid(&self, key: &[u8]) -> bool {
        self.is_empty() || !matches!(key.len(), 16 | 32)
    }
}

fn json_object_to_form(map: &serde_json::Map<String, Value>) -> String {
    map.iter()
        .map(|(k, v)| {
            let val = match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            format!(
                "{}={}",
                utf8_percent_encode(k, NON_ALPHANUMERIC),
                utf8_percent_encode(&val, NON_ALPHANUMERIC)
            )
        })
        .collect::<Vec<_>>()
        .join("&")
}

fn decode_maybe_encrypted_json(bytes: &[u8]) -> Option<Value> {
    if let Ok(v) = serde_json::from_slice::<Value>(bytes) {
        return Some(v);
    }
    if bytes.is_empty() || bytes.len() % 16 != 0 {
        return None;
    }
    let decrypted = Aes128EcbDec::new(EAPI_KEY.into())
        .decrypt_padded_vec_mut::<Pkcs7>(bytes)
        .ok()?;
    if decrypted.len() >= 2 && decrypted[0] == 0x1f && decrypted[1] == 0x8b {
        let mut gz = GzDecoder::new(&decrypted[..]);
        let mut out = Vec::new();
        gz.read_to_end(&mut out).ok()?;
        serde_json::from_slice::<Value>(&out).ok()
    } else {
        serde_json::from_slice::<Value>(&decrypted).ok()
    }
}

pub async fn netease_xeapi_post_internal(
    state: &AppState,
    api_path: &str,
    payload: Value,
    use_watchman: bool,
) -> Result<Value, String> {
    let sub = api_path
        .strip_prefix("/xeapi/")
        .or_else(|| api_path.strip_prefix("/eapi/"))
        .or_else(|| api_path.strip_prefix("/api/"))
        .unwrap_or(api_path.trim_start_matches('/'));
    let (route, query) = sub.split_once('?').unwrap_or((sub, ""));
    let url = if query.is_empty() {
        format!("https://interfacepc.music.163.com/xeapi/{route}")
    } else {
        format!("https://interfacepc.music.163.com/xeapi/{route}?{query}")
    };

    let anti_cheat = if use_watchman {
        generate_watchman_token()
    } else {
        String::new()
    };
    let (eapi_header, cookie_header) = build_pc_eapi_header_and_cookies(state, &anti_cheat);
    let mut obj = payload.as_object().cloned().unwrap_or_default();
    if !anti_cheat.is_empty() {
        obj.insert("checkToken".into(), json!(anti_cheat));
    }
    obj.insert("e_r".into(), json!("false"));
    obj.insert("header".into(), json!(Value::Object(eapi_header).to_string()));
    let form_body = json_object_to_form(&obj);
    let sess = XEAPI_SESSION.lock().unwrap().clone();
    let body = xeapi_encrypt_body(&form_body, query, &sess)?;

    let client = state.http.read().unwrap().clone();
    let mut req = client
        .post(&url)
        .header("Accept", "*/*")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Origin", "orpheus://orpheus")
        .header("X-Client-Enc-State", "ENCRYPTED")
        .header("x-aeapi", "true")
        .header("x-os", "pc")
        .header("x-appver", PC_APP_VER_EAPI)
        .header(
            "MConfig-Info",
            format!(r#"{{"IuRPVVmc3WWul9fT":{{"version":7340032,"appver":"{PC_APP_VER_EAPI}"}}}}"#),
        )
        .header("MG-Product-Name", "music")
        .header("Nm-GCore-Status", "1")
        .header("Cookie", cookie_header)
        .header(
            "User-Agent",
            format!(
                "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/{PC_APP_VER_EAPI}"
            ),
        )
        .body(body);
    if !anti_cheat.is_empty() {
        req = req.header("X-antiCheatToken", anti_cheat);
    }

    if let Ok(resp) = req.send().await {
        persist_set_cookies_pub(state, resp.headers(), true);
        if let (Some(ssid), Some(sskey)) = (
            resp.headers().get("x-encr-ssid").and_then(|v| v.to_str().ok()),
            resp.headers().get("x-encr-sskey").and_then(|v| v.to_str().ok()),
        ) {
            let key_bytes = if matches!(sskey.len(), 16 | 32) {
                Some(sskey.as_bytes().to_vec())
            } else {
                BASE64.decode(sskey).ok().filter(|k| matches!(k.len(), 16 | 32))
            };
            if let Some(k) = key_bytes {
                let mut guard = XEAPI_SESSION.lock().unwrap();
                guard.session_id = ssid.to_string();
                guard.session_key = k;
            }
        }
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                if let Some(doc) = decode_maybe_encrypted_json(&bytes) {
                    if doc.get("code").and_then(Value::as_i64) != Some(404) {
                        return Ok(doc);
                    }
                }
            }
        }
    }

    netease_eapi_post_internal(
        state,
        "interface.music.163.com",
        &format!("/eapi/{sub}"),
        payload,
        Some(EapiHeaderOverride {
            os: Some("pc".into()),
            use_watchman: Some(use_watchman),
            ..Default::default()
        }),
    )
    .await
}

#[tauri::command]
pub async fn netease_xeapi_post(
    state: State<'_, AppState>,
    api_path: String,
    payload: Option<Value>,
    use_watchman: Option<bool>,
) -> Result<Value, String> {
    netease_xeapi_post_internal(
        &state,
        &api_path,
        payload.unwrap_or_else(|| json!({})),
        use_watchman.unwrap_or(false),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xeapi_encrypt_body_builds_bsr_form() {
        let sess = XeapiSession {
            session_id: String::new(),
            session_key: Vec::new(),
            sk: "testsk123456".into(),
        };
        let body = xeapi_encrypt_body("a=1&b=2", "", &sess).unwrap();
        assert!(body.starts_with("B="));
        assert!(body.contains("&S="));
        assert!(body.contains("&R="));
    }
}
