use crate::audio_metadata::parse_audio_metadata;
use crate::config::AppState;
use md5::{Digest, Md5};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

const ALLOWED_CLOUD_BUCKETS: &[&str] = &["jd-musicrep-privatecloud-audio-public"];
const NOS_LBS_BASE_URL: &str = "https://wanproxy.127.net/lbs?version=1.0&bucketname=";

static PICKED_CLOUD_FILES: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();

fn picked_cloud_files() -> &'static Mutex<HashSet<PathBuf>> {
    PICKED_CLOUD_FILES.get_or_init(|| Mutex::new(HashSet::new()))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedCloudAudio {
    pub file_path: String,
    pub file_name: String,
    pub sanitized_name: String,
    pub ext: String,
    pub mime_type: String,
    pub size: u64,
    pub md5: String,
    pub title: String,
    pub artist: String,
    pub album: String,
}

fn sanitize_nos_filename(stem: &str) -> String {
    let cleaned: String = stem
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| if c == '.' { '_' } else { c })
        .collect();
    if cleaned.is_empty() {
        "song".into()
    } else {
        cleaned
    }
}

fn audio_mime_for_ext(ext: &str) -> &'static str {
    match ext {
        "flac" => "audio/flac",
        "m4a" | "mp4" => "audio/mp4",
        "wav" => "audio/wav",
        "aac" => "audio/aac",
        "ogg" => "audio/ogg",
        _ => "audio/mpeg",
    }
}

fn encode_nos_object_key(key: &str) -> String {
    key.replace('/', "%2F").replace(' ', "%20")
}

fn parse_lbs_upload_hosts(val: &Value) -> Vec<String> {
    val.get("upload")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str())
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
                .collect()
        })
        .unwrap_or_default()
}

fn truncate_error_body(text: &str) -> String {
    let compact: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = String::new();
    for ch in compact.chars().take(160) {
        out.push(ch);
    }
    out
}

async fn inspect_audio_for_cloud(path: &Path) -> Result<PickedCloudAudio, String> {
    let canon = fs::canonicalize(path).map_err(|e| e.to_string())?;
    let bytes = tokio::fs::read(&canon).await.map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("文件为空".into());
    }
    let ext = canon
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("mp3")
        .to_ascii_lowercase();
    let file_name = canon
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("song.mp3")
        .to_string();
    let stem = canon
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&file_name)
        .to_string();
    let sanitized_name = sanitize_nos_filename(&stem);
    let meta = parse_audio_metadata(&canon);
    let title = if meta.title.trim().is_empty() {
        sanitized_name.clone()
    } else {
        meta.title.trim().to_string()
    };
    let artist = if meta.artist.trim().is_empty() {
        "未知艺术家".to_string()
    } else {
        meta.artist.trim().to_string()
    };
    let album = if meta.album.trim().is_empty() {
        "未知专辑".to_string()
    } else {
        meta.album.trim().to_string()
    };
    let md5 = hex::encode(Md5::digest(&bytes));
    let size = bytes.len() as u64;
    let file_path = canon.to_string_lossy().to_string();
    picked_cloud_files().lock().unwrap().insert(canon);

    Ok(PickedCloudAudio {
        file_path,
        file_name,
        sanitized_name,
        mime_type: audio_mime_for_ext(&ext).to_string(),
        ext,
        size,
        md5,
        title,
        artist,
        album,
    })
}

#[tauri::command]
pub async fn netease_pick_cloud_audio_files(app: AppHandle) -> Result<Vec<PickedCloudAudio>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("选择要上传到音乐云盘的音频文件")
        .add_filter("音频文件", &["mp3", "flac", "m4a", "wav", "aac", "ogg"])
        .pick_files(move |files| {
            let _ = tx.send(files);
        });
    let Some(picked) = rx.await.ok().flatten() else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for item in picked {
        if let Ok(path) = item.into_path() {
            out.push(inspect_audio_for_cloud(&path).await?);
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn netease_upload_nos_file(
    state: State<'_, AppState>,
    file_path: String,
    bucket: String,
    object_key: String,
    token: String,
    md5_hex: String,
    content_type: String,
) -> Result<(), String> {
    if !ALLOWED_CLOUD_BUCKETS.contains(&bucket.as_str()) {
        return Err("不支持的云盘存储桶".into());
    }
    let canon = fs::canonicalize(Path::new(&file_path)).map_err(|e| e.to_string())?;
    if !picked_cloud_files().lock().unwrap().contains(&canon) {
        return Err("文件未通过上传选择授权".into());
    }
    let object_key = object_key.trim();
    let token = token.trim();
    if object_key.is_empty() || token.is_empty() {
        return Err("NOS 上传凭证不完整".into());
    }
    let bytes = tokio::fs::read(&canon).await.map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("文件为空".into());
    }

    let client = state.http.read().unwrap().clone();
    let lbs_url = format!("{NOS_LBS_BASE_URL}{bucket}");
    let lbs_hosts = match client.get(&lbs_url).send().await {
        Ok(res) if res.status().is_success() => res
            .json::<Value>()
            .await
            .ok()
            .map(|v| parse_lbs_upload_hosts(&v))
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    let hosts = if lbs_hosts.is_empty() {
        vec!["http://nosup-jd1.127.net".to_string()]
    } else {
        lbs_hosts
    };

    let encoded_key = encode_nos_object_key(object_key);
    let content_len = bytes.len().to_string();
    let mime = if content_type.trim().is_empty() {
        "audio/mpeg"
    } else {
        content_type.trim()
    };
    let mut last_err = String::new();
    for host in hosts {
        let upload_url = format!("{host}/{bucket}/{encoded_key}?offset=0&complete=true&version=1.0");
        match client
            .post(&upload_url)
            .header("x-nos-token", token)
            .header("Content-MD5", &md5_hex)
            .header("Content-Type", mime)
            .header("Content-Length", &content_len)
            .body(bytes.clone())
            .send()
            .await
        {
            Ok(res) if res.status().is_success() => return Ok(()),
            Ok(res) => {
                let status = res.status();
                let body = res.text().await.unwrap_or_default();
                let snippet = truncate_error_body(&body);
                last_err = if snippet.is_empty() {
                    format!("NOS 直传失败 (HTTP {status})")
                } else {
                    format!("NOS 直传失败 (HTTP {status}): {snippet}")
                };
            }
            Err(err) => {
                last_err = format!("NOS 直传连接失败 ({host}): {err}");
            }
        }
    }
    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_nos_names_keys_mimes_and_lbs_hosts() {
        assert_eq!(sanitize_nos_filename("my song.v1"), "mysong_v1");
        assert_eq!(sanitize_nos_filename("   "), "song");
        assert_eq!(audio_mime_for_ext("flac"), "audio/flac");
        assert_eq!(audio_mime_for_ext("mp3"), "audio/mpeg");
        assert_eq!(
            encode_nos_object_key("dir/sub/audio-file.mp3"),
            "dir%2Fsub%2Faudio-file.mp3"
        );
        let hosts = parse_lbs_upload_hosts(&serde_json::json!({
            "upload": ["http://nosup-jd1.127.net/", "invalid", "https://nosup-hz1.127.net"]
        }));
        assert_eq!(
            hosts,
            vec!["http://nosup-jd1.127.net", "https://nosup-hz1.127.net"]
        );
    }
}
