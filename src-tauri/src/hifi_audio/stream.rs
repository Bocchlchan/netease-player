use futures_util::StreamExt;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use symphonia::core::io::MediaSource;

const STREAM_TIMEOUT: Duration = Duration::from_secs(12);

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

pub(super) struct StreamHandle {
    task: tauri::async_runtime::JoinHandle<()>,
    cache: Arc<StreamCache>,
}

impl StreamHandle {
    fn cancel(&self) {
        self.task.abort();
        self.cache.update(|state| {
            if !state.done {
                state.error = Some("已取消音频流".into());
                state.done = true;
            }
        });
    }
}

impl Drop for StreamHandle {
    fn drop(&mut self) {
        self.cancel();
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
) -> Result<(GrowingMediaSource, StreamHandle), String> {
    let path =
        std::env::temp_dir().join(format!("ctunes-hifi-{:032x}.audio", rand::random::<u128>()));
    let writer = File::create_new(&path).map_err(|e| e.to_string())?;
    let cache = Arc::new(StreamCache {
        path,
        progress: Mutex::default(),
        ready: Condvar::new(),
    });
    let file = File::open(&cache.path).map_err(|e| e.to_string())?;
    let source = GrowingMediaSource {
        file,
        pos: 0,
        cache: cache.clone(),
    };
    let worker = cache.clone();
    let task = tauri::async_runtime::spawn(async move {
        let error = worker.download(client, url, writer).await.err();
        worker.update(|state| {
            state.done = true;
            state.error = error;
        });
    });
    let handle = StreamHandle { task, cache };
    let received = handle
        .cache
        .wait_for(|s| s.written >= 96 * 1024)
        .map_err(|e| e.to_string())?;
    if received == 0 {
        return Err("未收到音频数据".into());
    }
    Ok((source, handle))
}
