use crate::audio_metadata::parse_audio_metadata;
use crate::config::{save_config_locked, AppState};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

const AUDIO_EXTS: &[&str] = &["mp3", "flac", "m4a", "mp4", "wav", "aac", "ogg", "ec3", "eac3", "ncm"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedFileInfo {
    pub managed_download: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_video: Option<bool>,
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
    pub has_cover: bool,
    pub has_lyrics: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub song_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub br: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sr: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_depth: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
}

fn mp4_has_video(file: &mut (impl std::io::Read + std::io::Seek)) -> Option<bool> {
    use std::io::SeekFrom;
    fn scan(
        file: &mut (impl std::io::Read + std::io::Seek),
        mut pos: u64,
        end: u64,
        path: &[[u8; 4]],
    ) -> Option<bool> {
        let mut audio = false;
        while end.checked_sub(pos)? >= 8 {
            file.seek(SeekFrom::Start(pos)).ok()?;
            let mut header = [0; 8];
            file.read_exact(&mut header).ok()?;
            let (length, header_len) = match u32::from_be_bytes(header[..4].try_into().ok()?) {
                0 => (end - pos, 8),
                1 => {
                    let mut size = [0; 8];
                    file.read_exact(&mut size).ok()?;
                    (u64::from_be_bytes(size), 16)
                }
                size => (u64::from(size), 8),
            };
            if length < header_len || length > end - pos {
                return None;
            }
            if header[4..] == path[0] {
                let handler = if path.len() > 1 {
                    scan(file, pos + header_len, pos + length, &path[1..])
                } else if length >= header_len + 12 {
                    let mut data = [0; 12];
                    file.read_exact(&mut data).ok()?;
                    match &data[8..] {
                        b"vide" => Some(true),
                        b"soun" => Some(false),
                        _ => None,
                    }
                } else {
                    None
                };
                match handler {
                    Some(true) => return Some(true),
                    Some(false) => audio = true,
                    None => {}
                }
            }
            pos += length;
        }
        audio.then_some(false)
    }
    let end = file.seek(SeekFrom::End(0)).ok()?;
    scan(file, 0, end, &[*b"moov", *b"trak", *b"mdia", *b"hdlr"])
}

fn file_info(
    path: &Path,
    ext: &str,
    stat: &fs::Metadata,
    record: Option<crate::downloads::Record>,
) -> DownloadedFileInfo {
    if ext == "ncm" {
        let header = crate::ncm_file::read_meta(path);
        let ncm_meta = header.as_ref().and_then(|h| h.meta.as_ref());
        let has_cover = header.as_ref().is_some_and(|h| h.cover_len > 0);
        let display_ext = header
            .as_ref()
            .map(|h| crate::ncm_file::audio_ext_and_mime(h).0.to_ascii_uppercase())
            .unwrap_or_else(|| "NCM".to_string());
        let text = |value: &str| (!value.trim().is_empty()).then(|| value.trim().to_string());
        return DownloadedFileInfo {
            managed_download: record.is_some(),
            has_video: None,
            file_name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            file_path: path.to_string_lossy().into_owned(),
            ext: display_ext,
            size: stat.len(),
            mtime_ms: stat
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs_f64() * 1000.0)
                .unwrap_or_default(),
            title: ncm_meta.and_then(|m| text(&m.title)),
            artist: ncm_meta.and_then(|m| text(&m.artist)),
            album: ncm_meta.and_then(|m| text(&m.album)),
            has_cover,
            has_lyrics: false,
            song_id: ncm_meta.and_then(|m| m.song_id),
            album_id: ncm_meta.and_then(|m| m.album_id),
            artist_id: ncm_meta.and_then(|m| m.artist_id),
            cover_url: ncm_meta.and_then(|m| m.cover_url.clone()),
            date: None,
            track: None,
            br: ncm_meta.and_then(|m| m.br),
            sr: None,
            bit_depth: None,
            duration_ms: ncm_meta.and_then(|m| m.duration_ms),
            level: None,
        };
    }
    let meta = parse_audio_metadata(path);
    let managed_download = record.is_some();
    let saved = record.and_then(|r| r.metadata).unwrap_or_default();
    let has_video = if ext != "mp4" {
        None
    } else if saved.song_id > 0 || saved.level.as_deref() == Some("dolby") {
        Some(false)
    } else {
        fs::File::open(path).ok().and_then(|mut file| mp4_has_video(&mut file))
    };
    let text = |value: String| (!value.trim().is_empty()).then_some(value);
    DownloadedFileInfo {
        managed_download,
        has_video,
        file_name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        file_path: path.to_string_lossy().into_owned(),
        ext: ext.to_ascii_uppercase(),
        size: stat.len(),
        mtime_ms: stat
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64() * 1000.0)
            .unwrap_or_default(),
        title: text(meta.title).or_else(|| text(saved.title)),
        artist: text(meta.artist).or_else(|| text(saved.artist)),
        album: text(meta.album).or(saved.album),
        has_cover: meta.has_cover,
        has_lyrics: meta.has_lyrics || saved.lyrics.is_some(),
        song_id: meta
            .song_id
            .or((saved.song_id > 0).then_some(saved.song_id)),
        album_id: saved.album_id,
        artist_id: saved.artist_id,
        cover_url: saved.cover_url,
        date: meta.date.or(saved.date),
        track: meta.track.or(saved.track),
        br: meta.br.or(saved.br),
        sr: meta.sr.or(saved.sr),
        bit_depth: meta.bit_depth,
        duration_ms: meta.duration_ms.or(saved.duration_ms),
        level: saved.level,
    }
}

#[test]
fn mp4_track_detection_ignores_cover_art_and_handles_video_after_audio() {
    use std::io::Cursor;
    fn atom(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let size = (8 + data.len()) as u32;
        [&size.to_be_bytes()[..], kind, data].concat()
    }
    let track = |kind: &[u8]| {
        let data = [&[0; 8][..], kind].concat();
        atom(b"trak", &atom(b"mdia", &atom(b"hdlr", &data)))
    };
    let audio = [track(b"soun"), atom(b"udta", b"covr vide")].concat();
    let movie = [audio.clone(), track(b"vide")].concat();
    assert_eq!(mp4_has_video(&mut Cursor::new(atom(b"moov", &audio))), Some(false));
    assert_eq!(mp4_has_video(&mut Cursor::new(atom(b"moov", &movie))), Some(true));
    assert_eq!(mp4_has_video(&mut Cursor::new(b"bad file")), None);
}

pub(crate) fn can_read_local_audio(app: &AppHandle, state: &AppState, path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    AUDIO_EXTS.contains(&ext.as_str())
        && (is_path_in_allowed_dirs(path, &get_local_music_dirs_for_app(app, state))
            || fs::canonicalize(path)
                .is_ok_and(|p| state.dropped_files.lock().unwrap().contains(&p)))
}

#[tauri::command]
pub async fn netease_read_local_lyrics(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<Option<String>, String> {
    let path = PathBuf::from(file_path);
    if !can_read_local_audio(&app, &state, &path) {
        return Err("文件不在本地音乐目录中".into());
    }
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::audio_metadata::read_lyrics(&path).or_else(|| {
            let stat = fs::symlink_metadata(&path).ok()?;
            crate::downloads::read_record(&data_dir, &path, &stat)?
                .metadata?
                .lyrics
        })
    })
    .await
    .map_err(|e| e.to_string())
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
pub struct SaveImageResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub(crate) fn sanitize_file_name(raw: &str, fallback: &str) -> String {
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
pub async fn netease_list_local_music(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DownloadedFileInfo>, String> {
    let dirs = get_local_music_dirs_for_app(&app, &state);
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || scan_local_music(&dirs, &data_dir))
        .await
        .map_err(|e| e.to_string())
}

pub(crate) fn scan_local_music(dirs: &[String], data_dir: &Path) -> Vec<DownloadedFileInfo> {
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for (index, dir) in dirs.iter().enumerate() {
        let Ok(entries) = fs::read_dir(dir) else {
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
            if !seen.insert(full_path.clone()) {
                continue;
            }
            let Ok(stat) = fs::metadata(&full_path) else {
                continue;
            };
            let record = if index == 0 {
                crate::downloads::read_record(data_dir, &full_path, &stat)
            } else {
                None
            };
            items.push(file_info(&full_path, &ext_lower, &stat, record));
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
pub async fn netease_inspect_local_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<DownloadedFileInfo>, String> {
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
        if !seen.insert(canon.clone()) {
            continue;
        }
        let Ok(stat) = fs::metadata(&canon) else {
            continue;
        };
        state.dropped_files.lock().unwrap().insert(canon);
        items.push(file_info(&path, &ext_lower, &stat, None));
    }
    Ok(items)
}
