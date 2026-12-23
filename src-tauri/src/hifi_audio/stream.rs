use futures_util::StreamExt;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, LazyLock, Mutex, Weak};
use std::time::Duration;
use symphonia::core::io::MediaSource;

const STREAM_TIMEOUT: Duration = Duration::from_secs(12);
static DOWNLOADS: LazyLock<Mutex<HashMap<String, Weak<StreamDownload>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Default)]
struct StreamProgress {
    written: u64,
    total: Option<u64>,
    done: bool,
    error: Option<String>,
}

struct StreamCache {
    path: PathBuf,
    progress: Mutex<StreamProgress>,
    ready: Condvar,
}

impl Drop for StreamCache {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

impl StreamCache {
    fn update(&self, change: impl FnOnce(&mut StreamProgress)) {
        change(&mut self.progress.lock().unwrap());
        self.ready.notify_all();
    }

    fn wait_for(&self, ready: impl Fn(&StreamProgress) -> bool) -> io::Result<u64> {
        let mut state = self.progress.lock().unwrap();
        loop {
            if let Some(err) = &state.error {
                return Err(io::Error::other(err.clone()));
            }
            if state.done || ready(&state) {
                return Ok(state.written);
            }
            // A long download or a seek ahead is fine while data is arriving.
            let before = state.written;
            let (next, timeout) = self
                .ready
                .wait_timeout_while(state, STREAM_TIMEOUT, |s| {
                    !s.done && s.error.is_none() && s.written == before && !ready(s)
                })
                .unwrap();
            if timeout.timed_out() {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "缓冲音频超时"));
            }
            state = next;
        }
    }

    async fn download(
        &self,
        client: reqwest::Client,
        url: String,
        mut file: File,
    ) -> Result<(), String> {
        let request = client
            .get(url)
            .header(reqwest::header::REFERER, "https://music.163.com/");
        let response = tokio::time::timeout(STREAM_TIMEOUT, request.send())
            .await
            .map_err(|_| "音频流请求超时")?
            .map_err(|err| format!("音频流请求失败：{}", err.without_url()))?;
        if !response.status().is_success() {
            return Err(format!("音频流请求失败：HTTP {}", response.status()));
        }
        self.update(|state| state.total = response.content_length());
        let mut stream = response.bytes_stream();
        while let Some(chunk) = tokio::time::timeout(STREAM_TIMEOUT, stream.next())
            .await
            .map_err(|_| "音频流下载超时")?
        {
            let chunk = chunk.map_err(|err| format!("音频流下载中断：{}", err.without_url()))?;
            file.write_all(&chunk)
                .map_err(|err| format!("缓存写入失败：{err}"))?;
            self.update(|state| state.written += chunk.len() as u64);
        }
        Ok(())
    }
}

pub(super) type StreamHandle = Arc<StreamDownload>;

pub(super) struct StreamDownload {
    task: tauri::async_runtime::JoinHandle<()>,
    cache: Arc<StreamCache>,
}

impl Drop for StreamDownload {
    fn drop(&mut self) {
        self.task.abort();
        self.cache.update(|state| {
            if !state.done {
                state.error = Some("已取消音频流".into());
                state.done = true;
            }
        });
    }
}

pub(super) struct GrowingMediaSource {
    file: File,
    pos: u64,
    cache: Arc<StreamCache>,
}

impl Read for GrowingMediaSource {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        let written = self.cache.wait_for(|s| s.written > self.pos)?;
        let count = written.saturating_sub(self.pos).min(buf.len() as u64) as usize;
        let n = self.file.read(&mut buf[..count])?;
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for GrowingMediaSource {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        let target =
            match pos {
                SeekFrom::End(offset) => {
                    let written = self.cache.wait_for(|s| s.total.is_some())?;
                    let len = self.byte_len().unwrap_or(written);
                    SeekFrom::Start(len.checked_add_signed(offset).ok_or_else(|| {
                        io::Error::new(io::ErrorKind::InvalidInput, "无效的音频定位")
                    })?)
                }
                other => other,
            };
        self.pos = self.file.seek(target)?;
        Ok(self.pos)
    }
}

impl MediaSource for GrowingMediaSource {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        let state = self.cache.progress.lock().ok()?;
        state.total.or_else(|| state.done.then_some(state.written))
    }
}

pub(super) fn start_http_stream(
    client: reqwest::Client,
    url: String,
    prefetch: u64,
) -> Result<(GrowingMediaSource, StreamHandle), String> {
    let mut downloads = DOWNLOADS.lock().unwrap();
    let handle = if let Some(existing) = downloads
        .get(&url)
        .and_then(Weak::upgrade)
        .filter(|download| download.cache.progress.lock().unwrap().error.is_none())
    {
        existing
    } else {
        let path =
            std::env::temp_dir().join(format!("ctunes-hifi-{:032x}.audio", rand::random::<u128>()));
        let writer = File::create_new(&path).map_err(|e| e.to_string())?;
        let cache = Arc::new(StreamCache {
            path,
            progress: Mutex::default(),
            ready: Condvar::new(),
        });
        let worker = cache.clone();
        let request_url = url.clone();
        let task = tauri::async_runtime::spawn(async move {
            let error = worker.download(client, request_url, writer).await.err();
            worker.update(|state| {
                state.done = true;
                state.error = error;
            });
        });
        let download = Arc::new(StreamDownload { task, cache });
        downloads.retain(|_, current| current.strong_count() > 0);
        downloads.insert(url, Arc::downgrade(&download));
        download
    };
    drop(downloads);
    let cache = handle.cache.clone();
    let source = GrowingMediaSource {
        file: File::open(&cache.path).map_err(|e| e.to_string())?,
        pos: 0,
        cache,
    };
    let received = handle
        .cache
        .wait_for(|s| s.written >= prefetch)
        .map_err(|e| e.to_string())?;
    if received == 0 {
        return Err("未收到音频数据".into());
    }
    Ok((source, handle))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn readers_share_one_transfer_and_keep_independent_positions() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut request = [0; 4096];
            socket.read(&mut request).unwrap();
            socket
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\nabcdefgh",
                )
                .unwrap();
        });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let (mut first, first_handle) = start_http_stream(client.clone(), url.clone(), 1).unwrap();
        let (mut second, second_handle) = start_http_stream(client, url, 8).unwrap();
        assert!(Arc::ptr_eq(&first_handle, &second_handle));
        drop(first_handle);
        let mut bytes = [0; 2];
        second.seek(SeekFrom::Start(4)).unwrap();
        second.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"ef");
        first.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"ab");
        server.join().unwrap();
    }
}
