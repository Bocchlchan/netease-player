use crate::config::AppState;
use crate::hifi_dsp::{AudioFxMode, EQ_BAND_COUNT};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiOutputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HifiStatus {
    pub active: bool,
    pub mode: String, // "idle" | "exclusive" | "shared"
    pub track_id: String,
    pub device_name: String,
    pub source_sample_rate: u32,
    pub source_bit_depth: u16,
    pub output_sample_rate: u32,
    pub output_bit_depth: u16,
    pub output_container_bits: u16,
    pub output_format: String,
    pub decode_mode: String, // "hardware" | "software" | "unknown" | ""
    pub decoder_name: String,
    pub bit_perfect: bool,
    pub is_playing: bool,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub volume: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiSpectrumPayload {
    pub bars: Vec<f32>,
    pub bass: f32,
    pub energy: f32,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiPlayRequest {
    pub source: String,
    pub is_local: bool,
    pub track_id: String,
    pub mode: String, // "exclusive" | "shared"
    pub device_id: String,
    pub bit_perfect: bool,
    pub volume: f64,
    pub start_sec: f64,
    pub eq_enabled: bool,
    pub eq_gains: Vec<f64>,
    pub loudness_normalize: bool,
    #[serde(default)]
    pub fx_mode: String,
    #[serde(default)]
    pub fx_reverb: Option<bool>,
}

fn effective_fx_reverb(mode: AudioFxMode, reverb: Option<bool>) -> bool {
    reverb.unwrap_or(mode == AudioFxMode::SlowedReverb)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiPreloadRequest {
    pub for_track_id: String,
    pub source: String,
    pub is_local: bool,
    pub track_id: String,
}

fn gains_to_array(raw: &[f64]) -> [f64; EQ_BAND_COUNT] {
    let mut out = [0.0; EQ_BAND_COUNT];
    for (dst, src) in out.iter_mut().zip(raw.iter()) {
        if src.is_finite() {
            *dst = src.clamp(-12.0, 12.0);
        }
    }
    out
}

enum EngineCmd {
    Play {
        req: HifiPlayRequest,
        client: reqwest::Client,
    },
    Preload {
        req: HifiPreloadRequest,
        client: reqwest::Client,
    },
    ClearPreload,
    Pause,
    Resume,
    Stop(tokio::sync::oneshot::Sender<()>),
    Seek(f64),
    SetVolume(f64),
    SetEq {
        enabled: bool,
        gains: [f64; EQ_BAND_COUNT],
    },
    SetBitPerfect(bool),
    SetLoudness(bool),
    SetFx {
        mode: AudioFxMode,
        reverb: bool,
    },
}

fn audio_client(
    app: &AppHandle,
    state: &AppState,
    is_local: bool,
    source: &str,
) -> Result<reqwest::Client, String> {
    if is_local && !crate::library::can_read_local_audio(app, state, std::path::Path::new(source)) {
        return Err("文件不在允许的本地音乐目录中".into());
    }
    Ok(state.http.read().unwrap().clone())
}

#[cfg(windows)]
mod decoder;
#[cfg(windows)]
mod mf_decoder;

#[cfg(windows)]
mod output;
#[cfg(windows)]
mod stream;
#[cfg(windows)]
pub mod spectrogram;

#[cfg(windows)]
mod imp {
    use super::decoder::{DecodedTrack, Renderer};
    use super::output::{open_output, WasapiOutput};
    use super::*;
    use std::sync::mpsc::{self, Receiver, Sender};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::Emitter;
    use wasapi::*;

    // The guard is thread-affine, even though a decoded track can move between MTA threads.
    struct ComGuard(std::marker::PhantomData<*mut ()>);

    impl ComGuard {
        fn enter() -> Result<Self, String> {
            initialize_mta().ok().map_err(|e| format!("COM 初始化失败: {e}"))?;
            Ok(Self(std::marker::PhantomData))
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            // SAFETY: enter succeeded once on this thread and the guard is !Send.
            unsafe { deinitialize() };
        }
    }

    pub(super) fn send(app: &AppHandle, cmd: EngineCmd) -> Result<(), String> {
        static ENGINE: Mutex<Option<Sender<EngineCmd>>> = Mutex::new(None);
        let mut slot = ENGINE.lock().map_err(|_| "音频线程不可用")?;
        if let Some(tx) = slot.as_ref() {
            return tx.send(cmd).map_err(|e| e.to_string());
        }
        if !matches!(cmd, EngineCmd::Play { .. }) {
            return Ok(());
        }
        let (tx, rx) = mpsc::channel();
        let app = app.clone();
        let (ready, init) = mpsc::channel();
        std::thread::Builder::new()
            .name("ctunes-wasapi".into())
            .spawn(move || match ComGuard::enter() {
                Ok(_com) => {
                    if ready.send(Ok(())).is_ok() {
                        engine_loop(app, rx);
                    }
                }
                Err(message) => { let _ = ready.send(Err(message)); }
            })
            .map_err(|e| format!("无法启动音频线程：{e}"))?;
        init.recv().map_err(|e| e.to_string())??;
        tx.send(cmd).map_err(|e| e.to_string())?;
        *slot = Some(tx);
        Ok(())
    }

    type Loading = Receiver<Result<DecodedTrack, String>>;

    // Only the latest receiver is retained. Superseded loads cannot start playback.
    fn load_track(
        client: reqwest::Client,
        source: String,
        local: bool,
        id: String,
    ) -> Loading {
        let (tx, rx) = mpsc::channel();
        tauri::async_runtime::spawn_blocking(move || {
            let _com = match ComGuard::enter() {
                Ok(guard) => guard,
                Err(err) => {
                    let _ = tx.send(Err(err));
                    return;
                }
            };
            let result =
                DecodedTrack::open(client, &source, local, id).and_then(|mut track| {
                    if !track.decode_next_packet() {
                        return Err(track
                            .decode_error
                            .unwrap_or_else(|| "音频中没有可播放的内容".into()));
                    }
                    Ok(track)
                });
            let _ = tx.send(result);
        });
        rx
    }

    struct Engine {
        app: AppHandle,
        prefs: HifiPlayRequest,
        loading: Option<Loading>,
        preload: Option<Loading>,
        track: Option<DecodedTrack>,
        output: Option<WasapiOutput>,
        playing: bool,
        renderer: Renderer,
        raw: Vec<u8>,
        time_emit: Instant,
        spec_emit: Instant,
    }

    impl Engine {
        fn stop(&mut self) {
            if let Some(out) = self.output.take() {
                let _ = out.client.stop_stream();
            }
            self.track = None;
            self.loading = None;
            self.preload = None;
            self.playing = false;
        }

        fn notify(&mut self, error: Option<String>) {
            self.time_emit = Instant::now();
            let status = if let (Some(t), Some(o)) = (&self.track, &self.output) {
                let (decode_mode, decoder_name) = t.decode_info();
                HifiStatus {
                    active: true,
                    mode: if o.format.exclusive {
                        "exclusive"
                    } else {
                        "shared"
                    }
                    .into(),
                    track_id: self.prefs.track_id.clone(),
                    device_name: o.device_name.clone(),
                    source_sample_rate: t.sample_rate,
                    source_bit_depth: t.bit_depth,
                    output_sample_rate: o.reported.get_samplespersec(),
                    output_bit_depth: o.reported.get_validbitspersample(),
                    output_container_bits: o.reported.get_bitspersample(),
                    output_format: o.format_label(),
                    decode_mode: decode_mode.into(),
                    decoder_name,
                    bit_perfect: t.bit_perfect(
                        &o.format,
                        self.prefs.bit_perfect,
                        self.prefs.volume,
                    ) && {
                        let m = AudioFxMode::parse(&self.prefs.fx_mode);
                        !m.is_active() && !effective_fx_reverb(m, self.prefs.fx_reverb)
                    },
                    is_playing: self.playing,
                    position_sec: t.position_sec(),
                    duration_sec: t.duration_sec,
                    volume: self.prefs.volume,
                    warning: o.warning.clone(),
                    error,
                }
            } else {
                HifiStatus {
                    mode: "idle".into(),
                    track_id: self.prefs.track_id.clone(),
                    volume: self.prefs.volume,
                    error,
                    ..Default::default()
                }
            };
            let _ = self.app.emit("hifi:state", status);
        }

        fn command(&mut self, cmd: EngineCmd) -> Result<(), String> {
            match cmd {
                EngineCmd::Play { mut req, client } => {
                    self.stop();
                    self.loading = Some(load_track(
                        client,
                        std::mem::take(&mut req.source),
                        req.is_local,
                        req.track_id.clone(),
                    ));
                    req.volume = req.volume.clamp(0., 1.);
                    self.prefs = req;
                    self.playing = true;
                }
                EngineCmd::Preload { req, client } => {
                    if self.track.is_some() && req.for_track_id == self.prefs.track_id {
                        self.preload = Some(load_track(
                            client,
                            req.source,
                            req.is_local,
                            req.track_id,
                        ));
                    }
                    return Ok(());
                }
                EngineCmd::ClearPreload => {
                    self.preload = None;
                    return Ok(());
                }
                EngineCmd::Stop(released) => {
                    self.stop();
                    let _ = released.send(());
                }
                EngineCmd::Pause | EngineCmd::Resume => {
                    let play = matches!(cmd, EngineCmd::Resume);
                    if self.playing == play || (self.output.is_none() && self.loading.is_none()) {
                        return Ok(());
                    }
                    if let Some(out) = &self.output {
                        if play {
                            out.client.start_stream()
                        } else {
                            out.client.stop_stream()
                        }
                        .map_err(|e| format!("无法切换播放状态：{e}"))?;
                    }
                    self.playing = play;
                }
                EngineCmd::Seek(sec) => {
                    if self.loading.is_some() {
                        self.prefs.start_sec = sec;
                    } else if let (Some(t), Some(out)) = (&mut self.track, &self.output) {
                        t.seek(sec)?;
                        if self.playing {
                            out.client.stop_stream().map_err(|e| e.to_string())?;
                        }
                        out.client.reset_stream().map_err(|e| e.to_string())?;
                        if self.playing {
                            out.client.start_stream().map_err(|e| e.to_string())?;
                        }
                        self.renderer.reset();
                    }
                }
                EngineCmd::SetVolume(v) => self.prefs.volume = v.clamp(0., 1.),
                EngineCmd::SetEq { enabled, gains } => {
                    self.prefs.eq_enabled = enabled;
                    self.prefs.eq_gains = gains.to_vec();
                    self.renderer.peq.set_params(enabled, gains);
                    return Ok(());
                }
                EngineCmd::SetBitPerfect(enabled) => self.prefs.bit_perfect = enabled,
                EngineCmd::SetLoudness(enabled) => {
                    self.prefs.loudness_normalize = enabled;
                    return Ok(());
                }
                EngineCmd::SetFx { mode, reverb } => {
                    self.prefs.fx_mode = match mode {
                        AudioFxMode::Off => "off",
                        AudioFxMode::SlowedReverb => "slowed_reverb",
                        AudioFxMode::Nightcore => "nightcore",
                    }
                    .into();
                    self.prefs.fx_reverb = Some(reverb);
                    self.renderer.fx.set_params(mode, reverb);
                }
            }
            self.notify(None);
            Ok(())
        }

        fn open(&mut self, mut track: DecodedTrack) -> Result<(), String> {
            let p = &self.prefs;
            if p.start_sec > 0.0 {
                track.seek(p.start_sec)?;
            }
            let out = open_output(
                &p.mode,
                &p.device_id,
                track.sample_rate,
                track.channels,
                track.bit_depth,
            )?;
            self.renderer
                .peq
                .reconfigure(out.format.sample_rate as f64, out.format.channels);
            self.renderer
                .peq
                .set_params(p.eq_enabled, gains_to_array(&p.eq_gains));
            let fx_mode = AudioFxMode::parse(&p.fx_mode);
            let fx_reverb = effective_fx_reverb(fx_mode, p.fx_reverb);
            self.renderer
                .fx
                .reconfigure(out.format.sample_rate as f64, out.format.channels);
            self.renderer.fx.set_params(fx_mode, fx_reverb);
            self.renderer.reset();
            self.track = Some(track);
            self.output = Some(out);
            self.render(true)
        }

        fn render(&mut self, initial: bool) -> Result<(), String> {
            let (Some(track), Some(out)) = (&mut self.track, &self.output) else {
                return Ok(());
            };
            if !initial {
                out.event
                    .wait_for_event(500)
                    .map_err(|e| format!("音频设备没有响应：{e}"))?;
            }
            let available = out
                .client
                .get_available_space_in_frames()
                .map_err(|e| format!("音频设备不可用：{e}"))? as usize;
            if available == 0 {
                return Ok(());
            }
            self.raw.clear();
            let mut remaining = available;
            let mut next_format = None;
            let mut changed = false;
            loop {
                let count =
                    self.renderer
                        .append(track, &out.format, &self.prefs, remaining, &mut self.raw);
                if let Some(error) = track.decode_error.take() {
                    return Err(error);
                }
                remaining -= count;
                if remaining == 0 {
                    break;
                }
                let Some(next) = self.preload.take().and_then(|rx| rx.try_recv().ok()?.ok()) else {
                    break;
                };
                if next.sample_rate != out.format.sample_rate
                    || next.channels != out.format.channels
                    || next.bit_depth != track.bit_depth
                {
                    next_format = Some(next);
                    break;
                }
                // Finish this very buffer with the next track, without inserting silence.
                *track = next;
                changed = true;
            }
            if out.format.exclusive {
                self.raw.resize(available * out.format.block_align, 0);
            }
            if !self.raw.is_empty() {
                out.render
                    .write_to_device(&self.raw, None)
                    .map_err(|e| format!("音频输出失败：{e}"))?;
            }
            if initial && self.playing {
                out.client
                    .start_stream()
                    .map_err(|e| format!("启动音频流失败：{e}"))?;
            }
            if changed {
                self.prefs.track_id.clone_from(&track.track_id_str);
                let _ = self.app.emit(
                    "hifi:gapless",
                    serde_json::json!({ "trackId": self.prefs.track_id }),
                );
            }
            if self.spec_emit.elapsed() >= Duration::from_millis(33) {
                self.spec_emit = Instant::now();
                let snap = self
                    .renderer
                    .analyzer
                    .compute(out.format.sample_rate as f32);
                let _ = self.app.emit(
                    "hifi:spectrum",
                    HifiSpectrumPayload {
                        bars: snap.bars,
                        bass: snap.bass,
                        energy: snap.energy,
                    },
                );
            }
            if remaining > 0 && self.playing {
                out.drain();
                self.stop();
                if let Some(next) = next_format {
                    self.prefs.start_sec = 0.;
                    self.prefs.track_id.clone_from(&next.track_id_str);
                    self.playing = true;
                    let _ = self.app.emit(
                        "hifi:gapless",
                        serde_json::json!({ "trackId": self.prefs.track_id }),
                    );
                    return self.open(next);
                }
                self.notify(None);
                let _ = self.app.emit(
                    "hifi:ended",
                    serde_json::json!({ "trackId": self.prefs.track_id }),
                );
            } else if initial || changed || self.time_emit.elapsed() >= Duration::from_millis(180) {
                self.notify(None);
            }
            Ok(())
        }

        fn tick(&mut self) -> Result<(), String> {
            if let Some(loading) = &self.loading {
                let result = match loading.try_recv() {
                    Ok(result) => result,
                    Err(mpsc::TryRecvError::Empty) => return Ok(()),
                    Err(_) => return Err("音频加载任务中断".into()),
                };
                self.loading = None;
                self.open(result?)
            } else {
                self.render(false)
            }
        }
    }

    fn engine_loop(app: AppHandle, rx: Receiver<EngineCmd>) {
        let mut engine = Engine {
            app,
            prefs: HifiPlayRequest::default(),
            loading: None,
            preload: None,
            track: None,
            output: None,
            playing: false,
            renderer: Renderer::new(),
            raw: Vec::with_capacity(8192),
            time_emit: Instant::now(),
            spec_emit: Instant::now(),
        };
        loop {
            let wait = if engine.loading.is_some() {
                Duration::from_millis(10)
            } else if engine.playing {
                Duration::ZERO
            } else {
                Duration::from_secs(60)
            };
            let result = match rx.recv_timeout(wait) {
                Ok(cmd) => engine.command(cmd),
                Err(mpsc::RecvTimeoutError::Timeout)
                    if engine.playing || engine.loading.is_some() =>
                {
                    engine.tick()
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            };
            if let Err(message) = result {
                engine.stop();
                engine.notify(Some(message.clone()));
                let _ = engine.app.emit(
                    "hifi:error",
                    serde_json::json!({"trackId":engine.prefs.track_id,"message":message}),
                );
            }
        }
    }

    #[cfg(test)]
    #[test]
    fn mf_reader_can_move_between_two_mta_threads() {
        let _com = ComGuard::enter().unwrap();
        let mut wav = b"RIFF0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x02\0\x44\xac\0\0\x10\xb1\x02\0\x04\0\x10\0data\x0c\0\0\0".to_vec();
        wav.extend_from_slice(&[0; 12]);
        let path = std::env::temp_dir().join(format!("ctunes-mf-{:032x}.wav", rand::random::<u128>()));
        std::fs::write(&path, wav).unwrap();
        let source = path.clone();
        let mut reader = std::thread::spawn(move || {
            let _loader_com = ComGuard::enter().unwrap();
            super::mf_decoder::MfTrack::open(source.to_str().unwrap())
        }).join().unwrap().unwrap();
        let mut samples = Vec::new();
        let decoded = reader.decode_next(&mut samples);
        drop(reader);
        let _ = std::fs::remove_file(path);
        assert!(decoded.unwrap());
        assert_eq!(samples.len(), 6);
        // Dropping the reader must not have uninitialized the engine's MTA.
        assert_eq!(initialize_mta().0, 1); // S_FALSE (already initialized)
        unsafe { deinitialize() };
    }

    pub fn list_devices() -> Result<Vec<HifiOutputDevice>, String> {
        std::thread::spawn(|| {
            let _com = ComGuard::enter()?;
            let enumerator =
                DeviceEnumerator::new().map_err(|e| format!("无法初始化 WASAPI: {e}"))?;
            let default_id = enumerator
                .get_default_device(Direction::Render)
                .ok()
                .and_then(|d| d.get_id().ok())
                .unwrap_or_default();
            let collection = enumerator
                .get_device_collection(Direction::Render)
                .map_err(|e| format!("无法枚举音频输出设备: {e}"))?;
            let mut out = Vec::new();
            for dev_res in &collection {
                let Ok(dev) = dev_res else { continue };
                if dev.get_state().ok() != Some(DeviceState::Active) {
                    continue;
                }
                let Ok(id) = dev.get_id() else { continue };
                let name = dev.get_friendlyname().unwrap_or_else(|_| id.clone());
                let is_default = id == default_id;
                out.push(HifiOutputDevice {
                    id,
                    name,
                    is_default,
                });
            }
            out.sort_by(|a, b| {
                b.is_default
                    .cmp(&a.is_default)
                    .then_with(|| a.name.cmp(&b.name))
            });
            Ok(out)
        })
        .join()
        .map_err(|_| "读取音频设备失败")?
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn list_devices() -> Result<Vec<HifiOutputDevice>, String> {
        Ok(vec![])
    }
    pub(super) fn send(_app: &AppHandle, cmd: EngineCmd) -> Result<(), String> {
        match cmd {
            EngineCmd::Play { .. } | EngineCmd::Preload { .. } => {
                Err("仅 Windows 支持 WASAPI 输出".into())
            }
            _ => Ok(()),
        }
    }
}

#[tauri::command]
pub fn hifi_list_output_devices() -> Result<Vec<HifiOutputDevice>, String> {
    imp::list_devices()
}

#[tauri::command]
pub fn hifi_play(
    app: AppHandle,
    state: State<'_, AppState>,
    request: HifiPlayRequest,
) -> Result<(), String> {
    let client = audio_client(&app, &state, request.is_local, &request.source)?;
    imp::send(
        &app,
        EngineCmd::Play {
            req: request,
            client,
        },
    )
}

#[tauri::command]
pub fn hifi_preload(
    app: AppHandle,
    state: State<'_, AppState>,
    request: HifiPreloadRequest,
) -> Result<(), String> {
    let client = audio_client(&app, &state, request.is_local, &request.source)?;
    imp::send(
        &app,
        EngineCmd::Preload {
            req: request,
            client,
        },
    )
}

#[tauri::command]
pub fn hifi_clear_preload(app: AppHandle) -> Result<(), String> {
    imp::send(&app, EngineCmd::ClearPreload)
}

#[tauri::command]
pub fn hifi_pause(app: AppHandle) -> Result<(), String> {
    imp::send(&app, EngineCmd::Pause)
}

#[tauri::command]
pub fn hifi_resume(app: AppHandle) -> Result<(), String> {
    imp::send(&app, EngineCmd::Resume)
}

#[tauri::command]
pub async fn hifi_stop(app: AppHandle) -> Result<(), String> {
    // The WebView must wait for the device to be released, not just the command to queue.
    let (released, done) = tokio::sync::oneshot::channel();
    imp::send(&app, EngineCmd::Stop(released))?;
    // If no engine exists the sender is dropped and there is nothing to release.
    let _ = done.await;
    Ok(())
}

#[tauri::command]
pub fn hifi_seek(app: AppHandle, position_sec: f64) -> Result<(), String> {
    imp::send(&app, EngineCmd::Seek(position_sec))
}

#[tauri::command]
pub fn hifi_set_volume(app: AppHandle, volume: f64) -> Result<(), String> {
    imp::send(&app, EngineCmd::SetVolume(volume))
}

#[tauri::command]
pub fn hifi_set_eq(app: AppHandle, enabled: bool, gains: Vec<f64>) -> Result<(), String> {
    imp::send(
        &app,
        EngineCmd::SetEq {
            enabled,
            gains: gains_to_array(&gains),
        },
    )
}

#[tauri::command]
pub fn hifi_set_bit_perfect(app: AppHandle, bit_perfect: bool) -> Result<(), String> {
    imp::send(&app, EngineCmd::SetBitPerfect(bit_perfect))
}

#[tauri::command]
pub fn hifi_set_loudness_normalize(app: AppHandle, enabled: bool) -> Result<(), String> {
    imp::send(&app, EngineCmd::SetLoudness(enabled))
}

#[tauri::command]
pub fn hifi_set_fx(app: AppHandle, mode: String, reverb: Option<bool>) -> Result<(), String> {
    let parsed = AudioFxMode::parse(&mode);
    let rev = effective_fx_reverb(parsed, reverb);
    imp::send(&app, EngineCmd::SetFx { mode: parsed, reverb: rev })
}
