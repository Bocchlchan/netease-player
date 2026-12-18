use crate::audio_metadata::{parse_audio_metadata, write_audio_metadata, DownloadMetadata};
use crate::config::AppState;
use crate::library::{get_default_download_dir, sanitize_file_name};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::io::AsyncWriteExt;
use tokio::sync::oneshot;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    ok: bool,
    file_path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    warning: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    id: i64,
    request_id: &'a str,
    file_name: &'a str,
    received: u64,
    total: u64,
    percent: u32,
    status: &'static str,
}

pub struct ActiveDownload {
    request_id: String,
    cancel: Option<oneshot::Sender<()>>,
}

fn register(
    active: &mut HashMap<i64, ActiveDownload>,
    id: i64,
    request_id: String,
) -> Result<oneshot::Receiver<()>, String> {
    if active.contains_key(&id) {
        return Err("此下载任务已在进行中".into());
    }
    let (tx, rx) = oneshot::channel();
    active.insert(
        id,
        ActiveDownload {
            request_id,
            cancel: Some(tx),
        },
    );
    Ok(rx)
}

fn cancel(active: &mut HashMap<i64, ActiveDownload>, id: i64, request_id: &str) -> bool {
    // Keep the slot occupied until the owner has disposed of its partial file.
    active
        .get_mut(&id)
        .filter(|task| task.request_id == request_id)
        .and_then(|task| task.cancel.take())
        .is_some_and(|tx| tx.send(()).is_ok())
}

#[tauri::command]
pub fn netease_cancel_download(state: State<'_, AppState>, id: i64, request_id: String) -> bool {
    cancel(&mut state.active_downloads.lock().unwrap(), id, &request_id)
}

struct PartialFile(PathBuf);

impl Drop for PartialFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl PartialFile {
    fn create(dir: &Path) -> io::Result<(Self, fs::File)> {
        let path = dir.join(format!(".ctunes-{:032x}.part", rand::random::<u128>()));
        let file = fs::File::create_new(&path)?;
        Ok((Self(path), file))
    }

    // A check-then-rename would still overwrite a file created by a concurrent task.
    fn publish(self, name: &str) -> io::Result<PathBuf> {
        let path = Path::new(name);
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("song");
        let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("mp3");
        for n in 0..10_000 {
            let to = if n == 0 {
                self.0.with_file_name(name)
            } else {
                self.0.with_file_name(format!("{stem} ({n}).{ext}"))
            };
            match publish_new(&self.0, &to) {
                Ok(()) => return Ok(to),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::new(io::ErrorKind::AlreadyExists, "同名文件过多"))
    }
}

#[cfg(windows)]
fn publish_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileW;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(from), wide(to));
    // Both strings are NUL terminated. MoveFileW never replaces an existing destination.
    if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn publish_new(from: &Path, to: &Path) -> io::Result<()> {
    // The source and destination share a directory. Drop removes the temporary name.
    fs::hard_link(from, to)
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Record {
    size: u64,
    modified: SystemTime,
    sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) metadata: Option<DownloadMetadata>,
}

fn record_path(data_dir: &Path, file: &Path) -> PathBuf {
    let key = Sha256::digest(file.as_os_str().as_encoded_bytes());
    data_dir
        .join("downloads")
        .join(format!("{}.json", hex::encode(key)))
}

fn save_record(
    data_dir: &Path,
    path: &Path,
    sha256: String,
    metadata: Option<DownloadMetadata>,
) -> io::Result<()> {
    use std::io::Write;
    let stat = fs::metadata(path)?;
    let record = Record {
        size: stat.len(),
        modified: stat.modified()?,
        sha256,
        metadata,
    };
    let dir = data_dir.join("downloads");
    fs::create_dir_all(&dir)?;
    let (pending, mut file) = PartialFile::create(&dir)?;
    file.write_all(&serde_json::to_vec(&record)?)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&pending.0, record_path(data_dir, path))
}

pub(crate) fn read_record(data_dir: &Path, path: &Path, stat: &fs::Metadata) -> Option<Record> {
    let bytes = fs::read(record_path(data_dir, path)).ok()?;
    let record: Record = serde_json::from_slice(&bytes).ok()?;
    (stat.is_file() && stat.len() == record.size && stat.modified().ok()? == record.modified)
        .then_some(record)
}

pub(crate) fn matches_record(data_dir: &Path, path: &Path, stat: &fs::Metadata) -> bool {
    read_record(data_dir, path, stat).is_some()
}

fn verify_download(data_dir: &Path, dir: &Path, path: &Path) -> Result<Record, String> {
    const CHANGED: &str = "无法确认下载来源或文件已变更，已保留原文件";
    if path.parent() != Some(dir) {
        return Err(CHANGED.into());
    }
    let stat = fs::symlink_metadata(path).map_err(|_| CHANGED)?;
    let record = read_record(data_dir, path, &stat).ok_or(CHANGED)?;
    if digest(path).map_err(|_| CHANGED)? != record.sha256 {
        return Err(CHANGED.into());
    }
    Ok(record)
}

fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    Ok(hex::encode(hash.finalize()))
}

fn trusted_cover(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| host.ends_with(".126.net"))
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
}

async fn download_cover(state: &AppState, info: &mut DownloadMetadata) -> Option<Vec<u8>> {
    const LIMIT: usize = 8 * 1024 * 1024;
    let url = url::Url::parse(&info.cover_url.take()?)
        .ok()
        .filter(trusted_cover)?;
    info.cover_url = Some(url.to_string());
    let mut builder = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3 && trusted_cover(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }));
    let proxy = state
        .config
        .lock()
        .unwrap()
        .get("proxyRules")
        .and_then(|v| v.as_str())
        .and_then(crate::config::normalize_proxy_url);
    if let Some(proxy) = proxy {
        builder = builder.proxy(reqwest::Proxy::all(&proxy).ok()?);
    }
    let res = builder
        .build()
        .ok()?
        .get(url)
        .header(reqwest::header::REFERER, "https://music.163.com/")
        .header(reqwest::header::ACCEPT, "image/jpeg,image/png")
        .send()
        .await
        .ok()?;
    if !res.status().is_success() || res.content_length().is_some_and(|len| len > LIMIT as u64) {
        return None;
    }
    let mut bytes = Vec::new();
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.ok()?;
        if bytes.len() + chunk.len() > LIMIT {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    (bytes.starts_with(&[0xff, 0xd8, 0xff]) || bytes.starts_with(b"\x89PNG\r\n\x1a\n"))
        .then_some(bytes)
}

struct TaggedCopy {
    temp: PartialFile,
    digest: String,
    warning: Option<String>,
}

// A tag writer can fail part way through a rewrite. Never give it the only copy.
fn tag_copy(
    source: &Path,
    info: &DownloadMetadata,
    cover: Option<&[u8]>,
) -> Result<TaggedCopy, String> {
    let (temp, mut output) =
        PartialFile::create(source.parent().ok_or("下载目录无效")?).map_err(|e| e.to_string())?;
    let mut input = fs::File::open(source).map_err(|e| e.to_string())?;
    io::copy(&mut input, &mut output).map_err(|e| e.to_string())?;
    drop(output);
    write_audio_metadata(&temp.0, info, cover)?;
    let meta = parse_audio_metadata(&temp.0);
    if meta.title != info.title.trim() || (cover.is_some() && !meta.has_cover) {
        return Err("未能验证写入的歌曲信息".into());
    }
    let digest = digest(&temp.0).map_err(|e| e.to_string())?;
    Ok(TaggedCopy {
        temp,
        digest,
        warning: (!meta.has_cover).then(|| "歌曲信息已写入，封面暂未能嵌入".into()),
    })
}

fn prepare_tags(
    source: &Path,
    info: &DownloadMetadata,
    cover: Option<&[u8]>,
) -> Result<TaggedCopy, String> {
    // Retry on a fresh copy if the CDN returned a malformed/unsupported picture.
    match tag_copy(source, info, cover) {
        Err(_) if cover.is_some() => tag_copy(source, info, None),
        result => result,
    }
}

#[cfg(windows)]
fn replace_with_backup(path: &Path, tagged: &Path, backup: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (path, tagged, backup) = (wide(path), wide(tagged), wide(backup));
    // All three paths are NUL terminated and in the same directory.
    if unsafe {
        ReplaceFileW(
            path.as_ptr(),
            tagged.as_ptr(),
            backup.as_ptr(),
            0,
            std::ptr::null(),
            std::ptr::null(),
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace_with_backup(path: &Path, tagged: &Path, backup: &Path) -> io::Result<()> {
    fs::hard_link(path, backup)?;
    if let Err(err) = fs::rename(tagged, path) {
        let _ = fs::remove_file(backup);
        return Err(err);
    }
    Ok(())
}

// Serialize file changes with deletion, including the final ownership check.
static FILE_CHANGE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn repair_file(
    data_dir: &Path,
    dir: &Path,
    path: &Path,
    mut info: DownloadMetadata,
    cover: Option<&[u8]>,
) -> Result<DownloadResult, String> {
    let original = verify_download(data_dir, dir, path)?;
    if let Some(previous) = original.metadata {
        info.level = previous.level;
        info.br = previous.br;
        info.sr = previous.sr;
        if previous.song_id == info.song_id {
            info.lyrics = info.lyrics.or(previous.lyrics);
        }
    }
    let tagged =
        prepare_tags(path, &info, cover).map_err(|e| format!("补全失败，已保留原文件：{e}"))?;
    let _guard = FILE_CHANGE.lock().map_err(|_| "请重启后重试")?;
    if verify_download(data_dir, dir, path)?.sha256 != original.sha256 {
        return Err("歌曲已变更，请刷新后重试".into());
    }
    let backup = dir.join(format!(".ctunes-{:032x}.bak", rand::random::<u128>()));
    if let Err(err) = replace_with_backup(path, &tagged.temp.0, &backup) {
        if backup.exists() && !path.exists() {
            let _ = publish_new(&backup, path);
        }
        return Err(format!("无法替换文件，请检查是否被占用：{err}"));
    }
    if let Err(e) = save_record(data_dir, path, tagged.digest, Some(info)) {
        if fs::rename(&backup, path).is_err() {
            return Err(format!("记录写入失败，原文件备份位于 {}", backup.display()));
        }
        return Err(format!("记录写入失败，已恢复原文件：{e}"));
    }
    let _ = fs::remove_file(backup);
    Ok(DownloadResult {
        ok: true,
        file_path: Some(path.to_owned()),
        warning: tagged.warning,
    })
}

#[tauri::command]
pub async fn netease_repair_download_metadata(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
    mut metadata: DownloadMetadata,
) -> Result<DownloadResult, String> {
    let path = PathBuf::from(file_path);
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "flac" | "mp3" | "m4a" | "aac")
        || metadata.song_id <= 0
        || metadata.title.trim().is_empty()
        || path.parent() != Some(get_default_download_dir(&app, &state).as_path())
        || !fs::symlink_metadata(&path)
            .is_ok_and(|stat| matches_record(&state.data_dir, &path, &stat))
    {
        return Err("仅支持补全当前下载目录中有记录的歌曲".into());
    }
    let cover = download_cover(&state, &mut metadata).await;
    let data_dir = state.data_dir.clone();
    let dir = get_default_download_dir(&app, &state);
    tauri::async_runtime::spawn_blocking(move || {
        repair_file(&data_dir, &dir, &path, metadata, cover.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn recycle(path: &Path) -> Result<bool, String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
        FOFX_RECYCLEONDELETE, FOF_ALLOWUNDO, FOF_WANTNUKEWARNING,
    };
    // Use a dedicated STA for Shell operations. Never fall back to unlinking the file.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;
        let result = (|| -> windows::core::Result<bool> {
            let shell: IFileOperation =
                CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
            shell.SetOperationFlags(FOFX_RECYCLEONDELETE | FOF_ALLOWUNDO | FOF_WANTNUKEWARNING)?;
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
            shell.DeleteItem(&item, None)?;
            shell.PerformOperations()?;
            Ok(!shell.GetAnyOperationsAborted()?.as_bool())
        })();
        CoUninitialize();
        result.map_err(|e| format!("无法移到回收站：{e}"))
    }
}

#[cfg(not(windows))]
fn recycle(_path: &Path) -> Result<bool, String> {
    Err("此平台请在文件管理器中移到回收站".into())
}

#[tauri::command]
pub async fn netease_delete_download(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<bool, String> {
    let dir = get_default_download_dir(&app, &state);
    let path = PathBuf::from(&file_path);
    if path.parent() != Some(dir.as_path())
        || !fs::symlink_metadata(&path)
            .is_ok_and(|stat| matches_record(&state.data_dir, &path, &stat))
    {
        return Err("文件不在当前下载记录中，已保留原文件".into());
    }
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .message(format!("确定要把以下下载文件移到回收站吗？\n\n{file_path}"))
        .title("移到回收站")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "移到回收站".into(),
            "取消".into(),
        ))
        .show(move |confirmed| {
            let _ = tx.send(confirmed);
        });
    if !rx.await.unwrap_or(false) {
        return Ok(false);
    }
    let data_dir = state.data_dir.clone();
    let current = get_default_download_dir(&app, &state);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FILE_CHANGE.lock().map_err(|_| "请重启后重试")?;
        verify_download(&data_dir, &current, &path)?;
        if !recycle(&path)? {
            return Ok(false);
        }
        if path.try_exists().unwrap_or(true) {
            return Err("文件仍在原位置，请在文件夹中检查".into());
        }
        let _ = fs::remove_file(record_path(&data_dir, &path));
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn netease_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    request_id: String,
    url: String,
    file_name: String,
    metadata: Option<DownloadMetadata>,
) -> Result<DownloadResult, String> {
    let name = sanitize_file_name(&file_name, "song.mp3");
    let dir = get_default_download_dir(&app, &state);
    let client = state.http.read().unwrap().clone();
    let rx = register(
        &mut state.active_downloads.lock().unwrap(),
        id,
        request_id.clone(),
    )?;

    let transfer = async {
        let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
        if !response.status().is_success() {
            return Err(format!("下载失败: {}", response.status()));
        }
        let total = response.content_length().unwrap_or(0);
        let (temp, handle) = PartialFile::create(&dir).map_err(|e| e.to_string())?;
        let mut file = tokio::fs::File::from_std(handle);
        let mut hash = Sha256::new();
        let mut stream = response.bytes_stream();
        let mut received = 0u64;
        let mut last_emit = None;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| e.to_string())?;
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            hash.update(&chunk);
            received += chunk.len() as u64;
            if last_emit.is_none_or(|last: Instant| last.elapsed().as_millis() > 80) {
                last_emit = Some(Instant::now());
                let _ = app.emit(
                    "netease:download-progress",
                    Progress {
                        id,
                        request_id: &request_id,
                        file_name: &name,
                        received,
                        total,
                        percent: (received.saturating_mul(100).checked_div(total).unwrap_or(0))
                            .min(99) as u32,
                        status: "downloading",
                    },
                );
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if received == 0 || (total > 0 && received != total) {
            return Err("未收到完整的下载文件".into());
        }
        drop(file);
        let digest = hex::encode(hash.finalize());
        let Some(mut info) =
            metadata.filter(|m| id > 0 && m.song_id == id && !m.title.trim().is_empty())
        else {
            return Ok((temp, digest, None, None));
        };
        let cover = download_cover(&state, &mut info).await;
        // The worker owns both temporary files until it completes, even if cancelled.
        tauri::async_runtime::spawn_blocking(move || {
            match prepare_tags(&temp.0, &info, cover.as_deref()) {
                Ok(tagged) => (tagged.temp, tagged.digest, Some(info), tagged.warning),
                Err(_) => (
                    temp,
                    digest,
                    Some(info),
                    Some("已保留原音频，歌曲信息仅保存在播放器中".to_owned()),
                ),
            }
        })
        .await
        .map_err(|e| e.to_string())
    };
    let result = tokio::select! {
        biased;
        _ = rx => None,
        result = transfer => Some(result),
    };
    // Mark the transition into non-cancellable publication under the same lock
    // as cancellation, including when the last write and a cancellation race.
    let owner = state.active_downloads.lock().unwrap().remove(&id);
    let Some(result) = result.filter(|_| owner.is_some_and(|task| task.cancel.is_some())) else {
        return Ok(DownloadResult {
            ok: false,
            file_path: None,
            warning: None,
        });
    };
    let (temp, digest, metadata, warning) = result?;
    let path = temp.publish(&name).map_err(|e| e.to_string())?;
    save_record(&state.data_dir, &path, digest, metadata)
        .map_err(|e| format!("文件已保存至 {}，下载记录写入失败：{e}", path.display()))?;
    Ok(DownloadResult {
        ok: true,
        file_path: Some(path),
        warning,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::scan_local_music;
    use std::io::Write;
    use std::sync::Barrier;

    #[test]
    fn duplicate_and_late_cancellation_do_not_displace_the_owner() {
        let mut active = HashMap::new();
        let mut song = register(&mut active, 7, "first".into()).unwrap();
        let mut mv = register(&mut active, -7, "video".into()).unwrap();
        assert!(register(&mut active, 7, "second".into()).is_err());
        assert!(!cancel(&mut active, 7, "second"));
        assert!(cancel(&mut active, 7, "first"));
        assert_eq!(song.try_recv(), Ok(()));
        assert_eq!(mv.try_recv(), Err(oneshot::error::TryRecvError::Empty));
        assert!(register(&mut active, 7, "second".into()).is_err());
        active.remove(&7);
        let mut replacement = register(&mut active, 7, "second".into()).unwrap();
        assert!(!cancel(&mut active, 7, "first"));
        assert_eq!(
            replacement.try_recv(),
            Err(oneshot::error::TryRecvError::Empty)
        );
        assert!(cancel(&mut active, -7, "video"));
        assert_eq!(mv.try_recv(), Ok(()));
    }

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ctunes-download-test-{:032x}",
            rand::random::<u128>()
        ));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn parallel_downloads_keep_original_files_and_clean_up_temporaries() {
        let dir = temp_dir();
        let original = dir.join("name.mp3");
        fs::write(&original, b"old").unwrap();
        let (cancelled, file) = PartialFile::create(&dir).unwrap();
        drop(file);
        let ready = Barrier::new(2);
        std::thread::scope(|scope| {
            let ready = &ready;
            let dir = dir.as_path();
            for content in [b"one", b"two"] {
                scope.spawn(move || {
                    let (temp, mut file) = PartialFile::create(dir).unwrap();
                    file.write_all(content).unwrap();
                    drop(file);
                    ready.wait();
                    let saved = temp.publish("name.mp3").unwrap();
                    assert_eq!(fs::read(saved).unwrap(), content);
                });
            }
            drop(cancelled);
        });
        assert_eq!(fs::read(original).unwrap(), b"old");
        assert!(dir.join("name (1).mp3").exists());
        assert!(dir.join("name (2).mp3").exists());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_recorded_unchanged_files_in_current_download_dir_are_managed() {
        let root = temp_dir();
        let dir = root.join("default");
        let extra = root.join("external");
        fs::create_dir(&dir).unwrap();
        fs::create_dir(&extra).unwrap();
        let local = dir.join("local.mp3");
        let downloaded = dir.join("saved.mp3");
        let external = extra.join("external.mp3");
        fs::write(&local, b"local").unwrap();
        fs::write(&downloaded, b"saved").unwrap();
        fs::write(&external, b"other").unwrap();
        save_record(
            &root,
            &downloaded,
            hex::encode(Sha256::digest(b"saved")),
            None,
        )
        .unwrap();
        save_record(
            &root,
            &external,
            hex::encode(Sha256::digest(b"other")),
            None,
        )
        .unwrap();
        let dirs = [dir.display().to_string(), extra.display().to_string()];
        let files = scan_local_music(&dirs, &root);
        assert_eq!(files.len(), 3);
        let owned: Vec<_> = files.iter().filter(|f| f.managed_download).collect();
        assert_eq!(owned.len(), 1);
        assert_eq!(owned[0].file_name, "saved.mp3");
        assert!(verify_download(&root, &dir, &local).is_err());
        assert!(verify_download(&root, &dir, &external).is_err());
        assert!(verify_download(&root, &dir, &downloaded).is_ok());

        // Even replacement with an identical size and timestamp must be rejected.
        let modified = downloaded.metadata().unwrap().modified().unwrap();
        let mut file = fs::File::create(&downloaded).unwrap();
        file.write_all(b"local").unwrap();
        file.set_modified(modified).unwrap();
        drop(file);
        assert!(verify_download(&root, &dir, &downloaded).is_err());
        assert_eq!(fs::read(&local).unwrap(), b"local");
        assert_eq!(fs::read(&downloaded).unwrap(), b"local");
        assert_eq!(fs::read(&external).unwrap(), b"other");
        fs::remove_dir_all(root).unwrap();
    }
}
