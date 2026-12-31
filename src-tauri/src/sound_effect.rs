use crate::config::AppState;
use flate2::read::DeflateDecoder;
use md5::{Digest, Md5};
use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::time::Duration;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DecodedSoundEffect {
    pub eq_gains: Vec<f64>,
    pub preamp: f64,
    pub bass: f64,
    pub treble: f64,
    pub reverb: bool,
    pub kind: u16,
}

fn read_u32_le(slice: &[u8]) -> u32 {
    u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]])
}

fn read_u16_le(slice: &[u8]) -> u16 {
    u16::from_le_bytes([slice[0], slice[1]])
}

pub fn decode_ncae_bytes(data: &[u8]) -> Result<(u16, Vec<u8>), String> {
    if data.len() < 22 || &data[..4] != b"NCAE" {
        return Err("无效的音效文件头".into());
    }
    let payload = read_u32_le(&data[4..8]) as usize;
    let kind = read_u16_le(&data[14..16]);
    let key_len = data[16] as usize;
    if key_len < 5 || (key_len - 1) % 4 != 0 || 17 + key_len + payload != data.len() {
        return Err("损坏的音效文件".into());
    }
    if kind != 1 && kind != 2 {
        return Err("不支持的音效文件类型".into());
    }
    let blob = &data[17..17 + key_len];
    let mut key = Vec::with_capacity(key_len - 1);
    for (i, &b) in blob.iter().enumerate() {
        if i != 4 {
            key.push(b ^ blob[4]);
        }
    }
    let mut sbox = [0u8; 256];
    for (i, slot) in sbox.iter_mut().enumerate() {
        *slot = i as u8;
    }
    let mut j = 0usize;
    for i in 0..256 {
        j = (j + sbox[i] as usize + key[i % key.len()] as usize) & 255;
        sbox.swap(i, j);
    }
    let mut body = data[17 + key_len..].to_vec();
    for (i, byte) in body.iter_mut().enumerate() {
        let p = (i + 1) & 255;
        let a = sbox[p] as usize;
        let b = sbox[(p + a) & 255] as usize;
        *byte ^= sbox[(a + b) & 255];
    }
    let mut decoder = DeflateDecoder::new(&body[..]);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out).map_err(|e| format!("解压音效失败: {e}"))?;
    Ok((kind, out))
}

fn parse_effect_json(raw: &str, style: Option<&str>) -> Result<DecodedSoundEffect, String> {
    let doc: Value = serde_json::from_str(raw).map_err(|_| "无效的音效参数".to_string())?;
    let outer = if let Some(key) = style.filter(|s| !s.is_empty()) {
        doc.get(key).unwrap_or(&doc)
    } else {
        &doc
    };
    let root = outer
        .get("aev2")
        .filter(|v| v.is_object() && !v.as_object().unwrap().is_empty())
        .unwrap_or(outer);

    let mut eq_gains = vec![0.0; 10];
    if let Some(eq) = root.get("eq").filter(|v| v.get("on").and_then(Value::as_bool).unwrap_or(false)) {
        if let Some(vals) = eq.get("eqs").and_then(Value::as_array) {
            for (i, v) in vals.iter().take(10).enumerate() {
                eq_gains[i] = v.as_f64().unwrap_or(0.0).clamp(-12.0, 12.0);
            }
        }
    }
    let (bass, treble) = match root.get("bt").filter(|v| v.get("on").and_then(Value::as_bool).unwrap_or(false)) {
        Some(bt) => (
            bt.get("bass").and_then(Value::as_f64).unwrap_or(0.0).clamp(-12.0, 12.0),
            bt.get("treble").and_then(Value::as_f64).unwrap_or(0.0).clamp(-12.0, 12.0),
        ),
        None => (0.0, 0.0),
    };
    if bass != 0.0 {
        eq_gains[0] = (eq_gains[0] + bass * 0.6).clamp(-12.0, 12.0);
        eq_gains[1] = (eq_gains[1] + bass * 0.45).clamp(-12.0, 12.0);
        eq_gains[2] = (eq_gains[2] + bass * 0.25).clamp(-12.0, 12.0);
    }
    if treble != 0.0 {
        eq_gains[7] = (eq_gains[7] + treble * 0.25).clamp(-12.0, 12.0);
        eq_gains[8] = (eq_gains[8] + treble * 0.45).clamp(-12.0, 12.0);
        eq_gains[9] = (eq_gains[9] + treble * 0.6).clamp(-12.0, 12.0);
    }
    let preamp = root
        .get("cmp")
        .and_then(|c| c.get("pregain"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .clamp(-12.0, 6.0);
    let reverb = root
        .get("rvb")
        .and_then(|r| r.get("on"))
        .and_then(Value::as_bool)
        .unwrap_or(false);

    Ok(DecodedSoundEffect {
        eq_gains,
        preamp,
        bass,
        treble,
        reverb,
        kind: 1,
    })
}

#[tauri::command]
pub async fn netease_decode_sound_effect(
    state: State<'_, AppState>,
    url: String,
    expected_md5: Option<String>,
    style: Option<String>,
) -> Result<DecodedSoundEffect, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("无效的音效链接".into());
    }
    let client = state.http.read().unwrap().clone();
    let bytes = client
        .get(&url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| format!("下载音效失败: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("读取音效失败: {e}"))?;
    if let Some(md5) = expected_md5.map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()) {
        let actual = hex::encode(Md5::digest(&bytes));
        if actual != md5 {
            return Err("音效文件校验失败".into());
        }
    }
    let (kind, raw) = decode_ncae_bytes(&bytes)?;
    if kind != 1 {
        return Ok(DecodedSoundEffect {
            eq_gains: vec![0.0; 10],
            preamp: 0.0,
            bass: 0.0,
            treble: 0.0,
            reverb: true,
            kind,
        });
    }
    let text = String::from_utf8(raw).map_err(|_| "音效参数编码无效".to_string())?;
    parse_effect_json(&text, style.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::DeflateEncoder;
    use flate2::Compression;
    use std::io::Write;

    #[test]
    fn decodes_synthetic_ncae_effect_file() {
        let json = r#"{"aev2":{"eq":{"on":true,"eqs":[2,1,0,-1,0,1,2,1,0,1]},"rvb":{"on":true}}}"#;
        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(json.as_bytes()).unwrap();
        let mut body = enc.finish().unwrap();

        let blob = [0x11u8, 0x22, 0x33, 0x44, 0x55];
        let key: Vec<u8> = blob.iter().enumerate().filter(|(i, _)| *i != 4).map(|(_, &b)| b ^ blob[4]).collect();
        let mut sbox = [0u8; 256];
        for (i, slot) in sbox.iter_mut().enumerate() {
            *slot = i as u8;
        }
        let mut j = 0usize;
        for i in 0..256 {
            j = (j + sbox[i] as usize + key[i % key.len()] as usize) & 255;
            sbox.swap(i, j);
        }
        for (i, byte) in body.iter_mut().enumerate() {
            let p = (i + 1) & 255;
            let a = sbox[p] as usize;
            let b = sbox[(p + a) & 255] as usize;
            *byte ^= sbox[(a + b) & 255];
        }

        let mut file = Vec::new();
        file.extend_from_slice(b"NCAE");
        file.extend_from_slice(&(body.len() as u32).to_le_bytes());
        file.extend_from_slice(&[0u8; 6]);
        file.extend_from_slice(&1u16.to_le_bytes());
        file.push(blob.len() as u8);
        file.extend_from_slice(&blob);
        file.extend_from_slice(&body);

        let (kind, raw) = decode_ncae_bytes(&file).unwrap();
        assert_eq!(kind, 1);
        let parsed = parse_effect_json(&String::from_utf8(raw).unwrap(), None).unwrap();
        assert_eq!(parsed.eq_gains[0], 2.0);
        assert!(parsed.reverb);
    }
}
