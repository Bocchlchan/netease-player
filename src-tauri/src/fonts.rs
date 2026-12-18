use crate::config::AppState;
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::State;

const SOURCE: &str = "https://raw.githubusercontent.com/Bocchlchan/netease-player/b0cd8d9fde0f8197550f33d2f875728336366157/src/assets/fonts/";
const FALLBACK_SOURCE: &str = "https://raw.githubusercontent.com/Bocchlchan/netease-player/main/src/assets/fonts/";

#[derive(Clone, Copy)]
pub struct FontSpec {
    pub name: &'static str,
    pub weight: &'static str,
    pub size: usize,
    pub sha256: &'static str,
}

pub const FONTS: [FontSpec; 3] = [
    FontSpec {
        name: "Regular",
        weight: "400",
        size: 5243184,
        sha256: "fabe4031b34bdff17782010741f0c4f8a3317ffb7c5ec6cbee247f7a9430f6e1",
    },
    FontSpec {
        name: "Medium",
        weight: "500",
        size: 5312036,
        sha256: "f739ed5cbe1039ecba230708844906e5c16bc4106b0a627b6da227307369289d",
    },
    FontSpec {
        name: "Semibold",
        weight: "600 700",
        size: 5140204,
        sha256: "aa40b5f72b9e1dcb69a19dc88123c25736e80b41bda8dfa2b0c613c7601d43b5",
    },
];

#[derive(Debug, Clone, Serialize)]
pub struct PreparedFont {
    pub url: String,
    pub weight: String,
}

pub fn fonts_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("fonts")
}

pub fn is_valid_font_filename(name: &str) -> bool {
    FONTS
        .iter()
        .any(|f| format!("PingFangSC-{}.woff2", f.name) == name)
}

fn is_valid_bytes(bytes: &[u8], font: &FontSpec) -> bool {
    if bytes.len() != font.size {
        return false;
    }
    let digest = Sha256::digest(bytes);
    hex::encode(digest) == font.sha256
}

enum FetchError {
    NotFound,
    Other(String),
}

async fn fetch_font_bytes(
    client: &reqwest::Client,
    font: &FontSpec,
    url: &str,
) -> Result<Vec<u8>, FetchError> {
    let res = client
        .get(url)
        .timeout(Duration::from_secs(60))
        .header("Cache-Control", "no-store")
        .send()
        .await
        .map_err(|e| FetchError::Other(e.to_string()))?;

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(FetchError::NotFound);
    }
    if !res.status().is_success() {
        return Err(FetchError::Other(format!(
            "Font download failed: {}",
            res.status()
        )));
    }

    let mut bytes = Vec::with_capacity(font.size);
    let mut stream = res.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| FetchError::Other(e.to_string()))?;
        if bytes.len().saturating_add(chunk.len()) > font.size {
            return Err(FetchError::Other("Unexpected font size".into()));
        }
        bytes.extend_from_slice(&chunk);
    }
    if !is_valid_bytes(&bytes, font) {
        return Err(FetchError::Other("Font checksum mismatch".into()));
    }
    Ok(bytes)
}

async fn download_font(
    client: &reqwest::Client,
    font: &FontSpec,
    filename: &str,
) -> Result<Vec<u8>, String> {
    let primary = format!("{SOURCE}{filename}");
    match fetch_font_bytes(client, font, &primary).await {
        Ok(b) => Ok(b),
        Err(FetchError::NotFound) => {
            let fallback = format!("{FALLBACK_SOURCE}{filename}");
            fetch_font_bytes(client, font, &fallback)
                .await
                .map_err(|e| match e {
                    FetchError::NotFound => "Font not found: 404".into(),
                    FetchError::Other(msg) => msg,
                })
        }
        Err(FetchError::Other(msg)) => Err(msg),
    }
}

async fn prepare_one(
    client: &reqwest::Client,
    dir: &Path,
    font: &FontSpec,
) -> Result<PreparedFont, String> {
    let filename = format!("PingFangSC-{}.woff2", font.name);
    let file = dir.join(&filename);
    let cached_valid = tokio::fs::read(&file)
        .await
        .ok()
        .is_some_and(|b| is_valid_bytes(&b, font));

    if !cached_valid {
        let bytes = download_font(client, font, &filename).await?;
        let temp = dir.join(format!("{filename}.part"));
        let write_res = tokio::fs::write(&temp, &bytes).await;
        if let Err(err) = write_res {
            let _ = tokio::fs::remove_file(&temp).await;
            return Err(err.to_string());
        }
        if let Err(err) = tokio::fs::rename(&temp, &file).await {
            let _ = tokio::fs::remove_file(&temp).await;
            return Err(err.to_string());
        }
    }

    Ok(PreparedFont {
        url: format!("http://ctunes-asset.localhost/font/{filename}"),
        weight: font.weight.to_string(),
    })
}

#[tauri::command]
pub async fn fonts_prepare(state: State<'_, AppState>) -> Result<Option<Vec<PreparedFont>>, String> {
    let _guard = state.font_lock.lock().await;
    let dir = fonts_dir(&state.data_dir);
    if let Err(err) = tokio::fs::create_dir_all(&dir).await {
        eprintln!("Cloud fonts unavailable: {err}");
        return Ok(None);
    }
    let client = state.http.read().unwrap().clone();
    let (r0, r1, r2) = tokio::join!(
        prepare_one(&client, &dir, &FONTS[0]),
        prepare_one(&client, &dir, &FONTS[1]),
        prepare_one(&client, &dir, &FONTS[2]),
    );
    match (r0, r1, r2) {
        (Ok(a), Ok(b), Ok(c)) => Ok(Some(vec![a, b, c])),
        (a, b, c) => {
            if let Err(err) = a.and(b).and(c) {
                eprintln!("Cloud fonts unavailable: {err}");
            }
            Ok(None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_font_filenames_and_checksums() {
        assert!(is_valid_font_filename("PingFangSC-Regular.woff2"));
        assert!(is_valid_font_filename("PingFangSC-Medium.woff2"));
        assert!(is_valid_font_filename("PingFangSC-Semibold.woff2"));
        assert!(!is_valid_font_filename("../secret.key"));
        assert!(!is_valid_font_filename("Other.woff2"));
        assert!(!is_valid_bytes(b"bad", &FONTS[0]));
    }
}

