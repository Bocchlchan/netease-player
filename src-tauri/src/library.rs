use crate::audio_metadata::parse_audio_metadata;
use crate::config::{save_config_locked, AppState};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::io::AsyncWriteExt;
use tokio::sync::oneshot;

const AUDIO_EXTS: &[&str] = &["mp3", "flac", "m4a", "mp4", "wav", "aac", "ogg"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedFileInfo {
    pub file_name: String,
    pub file_path: String,
    pub ext: String,
    pub size: u64,
    pub mtime_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub id: i64,
    pub file_name: String,
    pub received: u64,
    pub total: u64,
    pub percent: u32,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirResult {
    pub ok: bool,
    pub dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirsResult {
    pub ok: bool,
    pub dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveImageResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn sanitize_file_name(raw: &str, fallback: &str) -> String {
    let input = if raw.trim().is_empty() { fallback } else { raw };
    input
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect()
}

pub fn get_default_download_dir(app: &AppHandle, state: &AppState) -> PathBuf {
    let configured = {
        let cfg = state.config.lock().unwrap();
        cfg.get("downloadDir")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
    };
    let dir = configured.unwrap_or_else(|| {
        app.path()
            .download_dir()
            .unwrap_or_else(|_| state.data_dir.clone())
            .join("NetEaseMusic")
    });
    if !dir.exists() {
        let _ = fs::create_dir_all(&dir);
    }
    dir
}

pub fn get_local_music_dirs_for_app(app: &AppHandle, state: &AppState) -> Vec<String> {
    let download_dir = get_default_download_dir(app, state)
        .to_string_lossy()
        .to_string();
    let extra: Vec<String> = {
        let cfg = state.config.lock().unwrap();
        cfg.get("localMusicDirs")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .collect()
            })
            .unwrap_or_default()
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for d in std::iter::once(download_dir).chain(extra) {
        if seen.insert(d.clone()) {
            out.push(d);
        }
    }
    out
}

pub fn is_path_in_allowed_dirs(candidate: &Path, allowed_dirs: &[String]) -> bool {
    let Ok(resolved_file) = fs::canonicalize(candidate) else {
        return false;
    };
    let Some(resolved_parent) = resolved_file.parent() else {
        return false;
    };
    for dir in allowed_dirs {
        if let Ok(resolved_base) = fs::canonicalize(dir) {
            if resolved_parent.starts_with(&resolved_base) {
                return true;
            }
        }
    }
    false
}

#[tauri::command]
pub fn netease_get_download_dir(app: AppHandle, state: State<'_, AppState>) -> String {
    get_default_download_dir(&app, &state)
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
pub async fn netease_choose_download_dir(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DirResult, String> {
    let default_dir = get_default_download_dir(&app, &state);
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("选择默认下载目录")
        .set_directory(&default_dir)
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });
    let picked = rx.await.ok().flatten();
    let Some(folder) = picked else {
        return Ok(DirResult {
            ok: false,
            dir: default_dir.to_string_lossy().to_string(),
        });
    };
    let chosen = folder.into_path().map_err(|e| e.to_string())?;
    let chosen_str = chosen.to_string_lossy().to_string();
    {
        let mut cfg = state.config.lock().unwrap();
        if !cfg.is_object() {
            *cfg = json!({});
        }
        cfg.as_object_mut()
            .unwrap()
            .insert("downloadDir".into(), Value::String(chosen_str.clone()));
        save_config_locked(&state, &cfg);
    }
    Ok(DirResult {
        ok: true,
        dir: chosen_str,
    })
}

#[tauri::command]
pub fn netease_get_local_music_dirs(app: AppHandle, state: State<'_, AppState>) -> Vec<String> {
    get_local_music_dirs_for_app(&app, &state)
}

#[tauri::command]
pub async fn netease_add_local_music_dir(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DirsResult, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("添加本地音乐目录")
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });
    let picked = rx.await.ok().flatten();
    let Some(folder) = picked else {
        return Ok(DirsResult {
            ok: false,
            dirs: get_local_music_dirs_for_app(&app, &state),
        });
    };
    let chosen = folder.into_path().map_err(|e| e.to_string())?;
    let chosen_str = chosen.to_string_lossy().to_string();
    {
        let mut cfg = state.config.lock().unwrap();
        if !cfg.is_object() {
            *cfg = json!({});
        }
        let obj = cfg.as_object_mut().unwrap();
        let entry = obj
            .entry("localMusicDirs".to_string())
            .or_insert_with(|| json!([]));
        if !entry.is_array() {
            *entry = json!([]);
        }
        let arr = entry.as_array_mut().unwrap();
        if !arr.iter().any(|v| v.as_str() == Some(&chosen_str)) {
            arr.push(Value::String(chosen_str));
            save_config_locked(&state, &cfg);
        }
    }
    Ok(DirsResult {
        ok: true,
        dirs: get_local_music_dirs_for_app(&app, &state),
    })
}

#[tauri::command]
pub fn netease_remove_local_music_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    dir_to_remove: String,
) -> Vec<String> {
    {
        let mut cfg = state.config.lock().unwrap();
        if let Some(arr) = cfg.get_mut("localMusicDirs").and_then(|v| v.as_array_mut()) {
            arr.retain(|v| v.as_str() != Some(&dir_to_remove));
            save_config_locked(&state, &cfg);
        }
    }
    get_local_music_dirs_for_app(&app, &state)
}

#[tauri::command]
pub fn netease_list_downloads(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Vec<DownloadedFileInfo> {
    let dirs = get_local_music_dirs_for_app(&app, &state);
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for dir in dirs {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if !file_type.is_file() {
                continue;
            }
            let full_path = entry.path();
            let ext_lower = full_path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !AUDIO_EXTS.contains(&ext_lower.as_str()) {
                continue;
            }
            let path_str = full_path.to_string_lossy().to_string();
            if !seen.insert(path_str.clone()) {
                continue;
            }
            let Ok(stat) = fs::metadata(&full_path) else {
                continue;
            };
            let mtime_ms = stat
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs_f64() * 1000.0)
                .unwrap_or(0.0);
            let meta = parse_audio_metadata(&full_path);
            let file_name = entry.file_name().to_string_lossy().to_string();
            items.push(DownloadedFileInfo {
                file_name,
                file_path: path_str,
                ext: ext_lower.to_ascii_uppercase(),
                size: stat.len(),
                mtime_ms,
                title: (!meta.title.is_empty()).then_some(meta.title),
                artist: (!meta.artist.is_empty()).then_some(meta.artist),
                album: (!meta.album.is_empty()).then_some(meta.album),
            });
        }
    }
    items.sort_by(|a, b| b.mtime_ms.total_cmp(&a.mtime_ms));
    items
}

#[tauri::command]
pub fn netease_show_item_in_folder(file_path: String) -> bool {
    if !file_path.is_empty() && Path::new(&file_path).exists() {
        #[cfg(windows)]
        {
            let _ = std::process::Command::new("explorer.exe")
                .args(["/select,", &file_path])
                .spawn();
        }
        #[cfg(not(windows))]
        {
            if let Some(parent) = Path::new(&file_path).parent() {
                let _ = std::process::Command::new("xdg-open").arg(parent).spawn();
            }
        }
    }
    true
}

#[tauri::command]
pub fn netease_delete_download(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> bool {
    if file_path.is_empty() {
        return false;
    }
    let path = Path::new(&file_path);
    if !path.exists() {
        return false;
    }
    let allowed = get_local_music_dirs_for_app(&app, &state);
    if !is_path_in_allowed_dirs(path, &allowed) {
        return false;
    }
    fs::remove_file(path).is_ok()
}

#[tauri::command]
pub fn netease_open_download_dir(app: AppHandle, state: State<'_, AppState>) -> bool {
    let dir = get_default_download_dir(&app, &state);
    let _ = app.opener().open_path(dir.to_string_lossy(), None::<&str>);
    true
}

#[tauri::command]
pub async fn desktop_save_image(
    app: AppHandle,
    data_url: String,
    suggested_name: Option<String>,
) -> Result<SaveImageResult, String> {
    let Some(b64) = data_url.strip_prefix("data:image/png;base64,") else {
        return Ok(SaveImageResult {
            ok: false,
            file_path: None,
            error: Some("无效的图片数据".into()),
        });
    };
    let Ok(bytes) = BASE64.decode(b64.trim()) else {
        return Ok(SaveImageResult {
            ok: false,
            file_path: None,
            error: Some("无效的图片数据".into()),
        });
    };
    let raw_name = sanitize_file_name(
        suggested_name.as_deref().unwrap_or("lyric-poster.png"),
        "lyric-poster.png",
    );
    let file_name = if raw_name.to_ascii_lowercase().ends_with(".png") {
        raw_name
    } else {
        format!("{raw_name}.png")
    };
    let default_dir = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().download_dir())
        .ok();
    let (tx, rx) = oneshot::channel();
    let mut builder = app
        .dialog()
        .file()
        .set_title("保存歌词卡片图片")
        .set_file_name(&file_name)
        .add_filter("PNG 图片", &["png"]);
    if let Some(dir) = default_dir {
        builder = builder.set_directory(dir);
    }
    builder.save_file(move |p| {
        let _ = tx.send(p);
    });
    let Some(chosen) = rx.await.ok().flatten() else {
        return Ok(SaveImageResult {
            ok: false,
            file_path: None,
            error: None,
        });
    };
    let target = chosen.into_path().map_err(|e| e.to_string())?;
    tokio::fs::write(&target, &bytes)
        .await
        .map_err(|e| e.to_string())?;
    Ok(SaveImageResult {
        ok: true,
        file_path: Some(target.to_string_lossy().to_string()),
        error: None,
    })
}

#[tauri::command]
pub async fn desktop_save_text_file(
    app: AppHandle,
    content: String,
    suggested_name: String,
    ext: String,
) -> Result<SaveImageResult, String> {
    let clean_ext = match ext.trim().to_ascii_lowercase().as_str() {
        "json" => "json",
        "m3u" => "m3u",
        _ => "txt",
    };
    let filter_label = match clean_ext {
        "json" => "JSON 文件",
        "m3u" => "M3U 播放列表",
        _ => "文本文件",
    };
    let raw_name = sanitize_file_name(&suggested_name, &format!("playlist.{clean_ext}"));
    let suffix = format!(".{clean_ext}");
    let file_name = if raw_name.to_ascii_lowercase().ends_with(&suffix) {
        raw_name
    } else {
        format!("{raw_name}{suffix}")
    };
    let default_dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().download_dir())
        .ok();
    let (tx, rx) = oneshot::channel();
    let mut builder = app
        .dialog()
        .file()
        .set_title("导出歌单")
        .set_file_name(&file_name)
        .add_filter(filter_label, &[clean_ext]);
    if let Some(dir) = default_dir {
        builder = builder.set_directory(dir);
    }
    builder.save_file(move |p| {
        let _ = tx.send(p);
    });
    let Some(chosen) = rx.await.ok().flatten() else {
        return Ok(SaveImageResult {
            ok: false,
            file_path: None,
            error: None,
        });
    };
    let target = chosen.into_path().map_err(|e| e.to_string())?;
    tokio::fs::write(&target, content.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    Ok(SaveImageResult {
        ok: true,
        file_path: Some(target.to_string_lossy().to_string()),
        error: None,
    })
}

#[tauri::command]
pub fn netease_inspect_local_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Vec<DownloadedFileInfo> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for raw in paths {
        let path = PathBuf::from(&raw);
        let Ok(canon) = fs::canonicalize(&path) else {
            continue;
        };
        if !canon.is_file() {
            continue;
        }
        let ext_lower = canon
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !AUDIO_EXTS.contains(&ext_lower.as_str()) {
            continue;
        }
        let path_str = path.to_string_lossy().to_string();
        if !seen.insert(canon.clone()) {
            continue;
        }
        let Ok(stat) = fs::metadata(&canon) else {
            continue;
        };
        let mtime_ms = stat
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64() * 1000.0)
            .unwrap_or(0.0);
        let meta = parse_audio_metadata(&canon);
        let file_name = canon
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("audio")
            .to_string();
        {
            let mut allow = state.dropped_files.lock().unwrap();
            allow.insert(canon);
        }
        items.push(DownloadedFileInfo {
            file_name,
            file_path: path_str,
            ext: ext_lower.to_ascii_uppercase(),
            size: stat.len(),
            mtime_ms,
            title: (!meta.title.is_empty()).then_some(meta.title),
            artist: (!meta.artist.is_empty()).then_some(meta.artist),
            album: (!meta.album.is_empty()).then_some(meta.album),
        });
    }
    items
}

#[tauri::command]
pub fn netease_cancel_download(state: State<'_, AppState>, id: i64) -> bool {
    let mut map = state.active_downloads.lock().unwrap();
    if let Some(cancel_tx) = map.remove(&id) {
        let _ = cancel_tx.send(());
        return true;
    }
    false
}

#[tauri::command]
pub async fn netease_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    url: String,
    file_name: String,
) -> Result<DownloadResult, String> {
    let safe_name = sanitize_file_name(&file_name, "song.mp3");
    let dir = get_default_download_dir(&app, &state);
    let dir_str = dir.to_string_lossy().to_string();
    let file_path = dir.join(&safe_name);
    let file_path_str = file_path.to_string_lossy().to_string();

    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
    {
        let mut map = state.active_downloads.lock().unwrap();
        map.insert(id, cancel_tx);
    }

    let result = async {
        let client = state.http.read().unwrap().clone();
        let res = client.get(&url).send().await.map_err(|e| e.to_string())?;
        if !res.status().is_success() {
            return Err(format!("下载失败: {}", res.status()));
        }
        let total = res.content_length().unwrap_or(0);
        let temp_path = dir.join(format!("{safe_name}.part"));
        let mut file = tokio::fs::File::create(&temp_path)
            .await
            .map_err(|e| e.to_string())?;
        let mut stream = res.bytes_stream();
        let mut received = 0u64;
        let mut last_emit = Instant::now();
        let mut first_emit = true;

        loop {
            tokio::select! {
                _ = &mut cancel_rx => {
                    drop(file);
                    let _ = tokio::fs::remove_file(&temp_path).await;
                    let _ = app.emit("netease:download-progress", DownloadProgressPayload {
                        id,
                        file_name: safe_name.clone(),
                        received: 0,
                        total: 0,
                        percent: 0,
                        status: "error".into(),
                        file_path: None,
                        error: Some("已取消下载".into()),
                    });
                    return Ok(DownloadResult { ok: false, file_path: None, dir: None });
                }
                chunk_opt = stream.next() => {
                    let Some(chunk_res) = chunk_opt else {
                        break;
                    };
                    let chunk = chunk_res.map_err(|e| e.to_string())?;
                    file.write_all(&chunk).await.map_err(|e| e.to_string())?;
                    received = received.saturating_add(chunk.len() as u64);
                    if first_emit || last_emit.elapsed().as_millis() > 80 || (total > 0 && received >= total) {
                        first_emit = false;
                        last_emit = Instant::now();
                        let percent = if total > 0 {
                            ((received as f64 / total as f64) * 100.0).round().min(100.0) as u32
                        } else {
                            0
                        };
                        let _ = app.emit("netease:download-progress", DownloadProgressPayload {
                            id,
                            file_name: safe_name.clone(),
                            received,
                            total,
                            percent,
                            status: "downloading".into(),
                            file_path: Some(file_path_str.clone()),
                            error: None,
                        });
                    }
                }
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        drop(file);
        tokio::fs::rename(&temp_path, &file_path)
            .await
            .map_err(|e| {
                let _ = fs::remove_file(&temp_path);
                e.to_string()
            })?;

        let _ = app.emit(
            "netease:download-progress",
            DownloadProgressPayload {
                id,
                file_name: safe_name,
                received,
                total: if total > 0 { total } else { received },
                percent: 100,
                status: "done".into(),
                file_path: Some(file_path_str.clone()),
                error: None,
            },
        );
        Ok(DownloadResult {
            ok: true,
            file_path: Some(file_path_str),
            dir: Some(dir_str),
        })
    }
    .await;

    state.active_downloads.lock().unwrap().remove(&id);
    result
}
