use crate::config::{
    get_desktop_lyric_style, load_lyric_bounds, save_lyric_bounds, update_lyric_style_patch,
    AppState, DesktopLyricStyle, LyricBounds, LyricPayload, LyricWordPayload, PlaybackState,
    ProgrammaticResize,
};
use crate::fonts;
use crate::library::can_read_local_audio;
use serde::Serialize;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const LYRIC_WINDOW_LABEL: &str = "desktop-lyric";
const TRAY_ID: &str = "ctunes-tray";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLyricEventData {
    pub text: String,
    pub translation: String,
    pub is_playing: bool,
    pub words: Vec<LyricWordPayload>,
    pub playback_time: f64,
    pub playback_rate: f64,
    pub line_key: String,
    pub sync_seq: u64,
    pub font_size: f64,
    pub color_index: u32,
    pub show_translation: bool,
    pub locked: bool,
    pub font_weight: u32,
    pub stroke_style: String,
}

pub fn align_window_buttons(win: &tauri::WebviewWindow) {
    use objc2::{msg_send, rc::Retained, runtime::AnyObject};
    use objc2_foundation::{NSPoint, NSRect};

    if win.is_fullscreen().unwrap_or(false) {
        return;
    }
    let Ok(window) = win.ns_window() else {
        return;
    };
    unsafe {
        let window = &*window.cast::<AnyObject>();
        let window_frame: NSRect = msg_send![window, frame];
        for index in 0usize..3 {
            let Some(button): Option<Retained<AnyObject>> =
                msg_send![window, standardWindowButton: index]
            else {
                continue;
            };
            let Some(parent): Option<Retained<AnyObject>> = msg_send![&*button, superview] else {
                continue;
            };
            let mut frame: NSRect = msg_send![&*button, frame];
            let point = NSPoint::new(0.0, window_frame.size.height - 25.0);
            let target: NSPoint = msg_send![
                &*parent,
                convertPoint: point,
                fromView: std::ptr::null::<AnyObject>()
            ];
            frame.origin.y = target.y - frame.size.height / 2.0;
            let _: () = msg_send![&*button, setFrameOrigin: frame.origin];
        }
    }
}

pub fn enable_native_antialiasing(win: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        use objc2::{msg_send, runtime::AnyObject};

        let Ok(window) = win.ns_window() else {
            return;
        };
        unsafe {
            let window = &*window.cast::<AnyObject>();
            let Some(content_view): Option<objc2::rc::Retained<AnyObject>> =
                msg_send![window, contentView]
            else {
                return;
            };
            let _: () = msg_send![&*content_view, setWantsLayer: true];
            let Some(layer): Option<objc2::rc::Retained<AnyObject>> =
                msg_send![&*content_view, layer]
            else {
                return;
            };
            let scale: f64 = msg_send![window, backingScaleFactor];
            let _: () = msg_send![&*layer, setContentsScale: scale];
            let _: () = msg_send![&*layer, setAllowsEdgeAntialiasing: true];
            let _: () = msg_send![&*layer, setEdgeAntialiasingMask: 15u64];
        }
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn send_player_command(app: &AppHandle, cmd: &str) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.emit("desktop:player-command", cmd);
    }
}

fn build_lyric_event_data(state: &AppState) -> DesktopLyricEventData {
    let payload = state.last_lyric_payload.lock().unwrap().clone();
    let style = {
        let cfg = state.config.lock().unwrap();
        get_desktop_lyric_style(&cfg)
    };
    DesktopLyricEventData {
        text: payload.text,
        translation: payload.translation,
        is_playing: payload.is_playing,
        words: payload.words,
        playback_time: payload.playback_time,
        playback_rate: payload.playback_rate,
        line_key: payload.line_key,
        sync_seq: payload.sync_seq,
        font_size: style.font_size,
        color_index: style.color_index,
        show_translation: style.show_translation,
        locked: style.locked,
        font_weight: style.font_weight,
        stroke_style: style.stroke_style,
    }
}

pub fn emit_desktop_lyric_data(app: &AppHandle) {
    let state = app.state::<AppState>();
    let data = build_lyric_event_data(&state);
    if let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) {
        let _ = win.emit("desktop:lyric-data", data);
    }
}

fn format_playback_title(playback: &PlaybackState, max_chars: usize) -> String {
    let title = playback.title.trim();
    let artist = playback.artist.trim();
    let line = if title.is_empty() {
        "cTunes".to_string()
    } else if artist.is_empty() {
        title.to_string()
    } else {
        format!("{title} - {artist}")
    };
    line.chars().take(max_chars).collect()
}

pub fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let state = app.state::<AppState>();
    let playback = state.last_playback_state.lock().unwrap().clone();
    let style: DesktopLyricStyle = {
        let cfg = state.config.lock().unwrap();
        get_desktop_lyric_style(&cfg)
    };
    let lyric_open = app.get_webview_window(LYRIC_WINDOW_LABEL).is_some();
    let short_title = format_playback_title(&playback, 42);

    let header = MenuItem::with_id(app, "header", short_title, false, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let toggle = MenuItem::with_id(
        app,
        "toggle",
        if playback.is_playing {
            "暂停"
        } else {
            "播放"
        },
        true,
        None::<&str>,
    )?;
    let prev = MenuItem::with_id(app, "prev", "上一首", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", "下一首", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let lyric = CheckMenuItem::with_id(app, "lyric", "桌面歌词", true, lyric_open, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "退出 cTunes", true, None::<&str>)?;

    let menu = Menu::new(app)?;
    menu.append(&header)?;
    menu.append(&sep1)?;
    menu.append(&toggle)?;
    menu.append(&prev)?;
    menu.append(&next)?;
    menu.append(&sep2)?;
    menu.append(&lyric)?;
    if lyric_open {
        let lock_item = MenuItem::with_id(
            app,
            "lock-lyric",
            if style.locked {
                "解锁桌面歌词"
            } else {
                "锁定桌面歌词"
            },
            true,
            None::<&str>,
        )?;
        menu.append(&lock_item)?;
    }
    menu.append(&show)?;
    menu.append(&sep3)?;
    menu.append(&quit)?;
    Ok(menu)
}

pub fn update_tray_menu(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let state = app.state::<AppState>();
    let playback = state.last_playback_state.lock().unwrap().clone();
    let short_tip = format_playback_title(&playback, 120);
    let _ = tray.set_tooltip(Some(&short_tip));
    if let Ok(menu) = build_tray_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
}

pub fn set_lyric_locked_impl(app: &AppHandle, locked: bool) -> bool {
    let state = app.state::<AppState>();
    let patch = serde_json::json!({ "locked": locked });
    update_lyric_style_patch(&state, &patch);
    if let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) {
        let _ = win.set_ignore_cursor_events(locked);
        emit_desktop_lyric_data(app);
    }
    update_tray_menu(app);
    locked
}

fn is_bounds_visible(app: &AppHandle, b: &LyricBounds) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return true;
    };
    if monitors.is_empty() {
        return true;
    }
    let min_x = b.x;
    let min_y = b.y;
    let max_x = b.x.saturating_add(b.width as i32);
    let max_y = b.y.saturating_add(b.height as i32);
    monitors.iter().any(|m| {
        let scale = m.scale_factor();
        let wa = m.work_area();
        let wx1 = (wa.position.x as f64 / scale).round() as i32;
        let wy1 = (wa.position.y as f64 / scale).round() as i32;
        let wx2 = wx1.saturating_add((wa.size.width as f64 / scale).round() as i32);
        let wy2 = wy1.saturating_add((wa.size.height as f64 / scale).round() as i32);
        max_x > wx1 + 40 && min_x < wx2 - 40 && max_y > wy1 + 24 && min_y < wy2 - 24
    })
}

pub fn toggle_desktop_lyric_impl(
    app: &AppHandle,
    force_visible: Option<bool>,
) -> Result<bool, String> {
    let currently_open = app.get_webview_window(LYRIC_WINDOW_LABEL).is_some();
    let target = force_visible.unwrap_or(!currently_open);

    if !target {
        if let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) {
            let _ = win.close();
        }
        if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            let _ = main.emit("desktop:lyric-visible-change", false);
        }
        update_tray_menu(app);
        return Ok(false);
    }

    if currently_open {
        if let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) {
            let _ = win.unminimize();
            let _ = win.show();
            emit_desktop_lyric_data(app);
        }
        return Ok(true);
    }

    let state = app.state::<AppState>();
    let saved = load_lyric_bounds(&state).filter(|b| is_bounds_visible(app, b));
    let style = {
        let cfg = state.config.lock().unwrap();
        get_desktop_lyric_style(&cfg)
    };
    let primary_wa_w = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.work_area().size.width as f64 / m.scale_factor())
        .unwrap_or(1440.0);
    let max_lyric_w = (primary_wa_w - 40.0).clamp(720.0, 1600.0).round() as u32;
    let width = saved
        .as_ref()
        .map(|b| b.width.clamp(380, max_lyric_w))
        .unwrap_or_else(|| (primary_wa_w * 0.56).clamp(520.0, 820.0).round() as u32);
    let height = saved
        .as_ref()
        .map(|b| b.height.clamp(80, 360))
        .unwrap_or(124);
    *state.lyric_base_height.lock().unwrap() = height;
    *state.lyric_programmatic_resize.lock().unwrap() = None;

    let url = WebviewUrl::App("desktop-lyric.html".into());
    let mut builder = WebviewWindowBuilder::new(app, LYRIC_WINDOW_LABEL, url)
        .title("cTunes · 桌面歌词")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .focused(false)
        .inner_size(width as f64, height as f64)
        .min_inner_size(360.0, 76.0)
        .max_inner_size(max_lyric_w as f64, 360.0);

    if let Some(ref b) = saved {
        builder = builder.position(b.x as f64, b.y as f64);
    } else if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let wa = monitor.work_area();
        let wa_x = wa.position.x as f64 / scale;
        let wa_y = wa.position.y as f64 / scale;
        let wa_w = wa.size.width as f64 / scale;
        let wa_h = wa.size.height as f64 / scale;
        let x = wa_x + (wa_w - width as f64) / 2.0;
        let y = wa_y + wa_h - height as f64 - 28.0;
        builder = builder.position(x, y);
    }

    let win = builder.build().map_err(|err| {
        eprintln!("[desktop-lyric] failed to create window: {err}");
        format!("无法打开桌面歌词：{err}")
    })?;
    enable_native_antialiasing(&win);

    if style.locked {
        let _ = win.set_ignore_cursor_events(true);
    }
    let _ = win.show();
    let app_for_ev = app.clone();
    let win_for_ev = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) => {
            let state = app_for_ev.state::<AppState>();
            let scale = win_for_ev.scale_factor().unwrap_or(1.0);
            if let (Ok(pos), Ok(size)) = (win_for_ev.outer_position(), win_for_ev.inner_size()) {
                let base_h = *state.lyric_base_height.lock().unwrap();
                save_lyric_bounds(
                    &state,
                    &LyricBounds {
                        x: (pos.x as f64 / scale).round() as i32,
                        y: (pos.y as f64 / scale).round() as i32,
                        width: (size.width as f64 / scale).round() as u32,
                        height: base_h,
                    },
                );
            }
        }
        WindowEvent::Resized(phys_size) => {
            let state = app_for_ev.state::<AppState>();
            let scale = win_for_ev.scale_factor().unwrap_or(1.0);
            let logical_h = (phys_size.height as f64 / scale).round() as u32;
            let logical_w = (phys_size.width as f64 / scale).round() as u32;
            let skip = {
                let guard = state.lyric_programmatic_resize.lock().unwrap();
                guard.as_ref().is_some_and(|p| {
                    Instant::now() < p.expires_at && (logical_h as i32 - p.height as i32).abs() <= 2
                })
            };
            if !skip {
                *state.lyric_programmatic_resize.lock().unwrap() = None;
                *state.lyric_base_height.lock().unwrap() = logical_h;
                if let Ok(pos) = win_for_ev.outer_position() {
                    save_lyric_bounds(
                        &state,
                        &LyricBounds {
                            x: (pos.x as f64 / scale).round() as i32,
                            y: (pos.y as f64 / scale).round() as i32,
                            width: logical_w,
                            height: logical_h,
                        },
                    );
                }
            }
        }
        WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
            let state = app_for_ev.state::<AppState>();
            if let (Ok(pos), Ok(size)) = (win_for_ev.outer_position(), win_for_ev.inner_size()) {
                let base_h = *state.lyric_base_height.lock().unwrap();
                save_lyric_bounds(
                    &state,
                    &LyricBounds {
                        x: (pos.x as f64 / scale_factor).round() as i32,
                        y: (pos.y as f64 / scale_factor).round() as i32,
                        width: (size.width as f64 / scale_factor).round() as u32,
                        height: base_h,
                    },
                );
            }
            emit_desktop_lyric_data(&app_for_ev);
        }
        WindowEvent::Destroyed => {
            if let Some(main) = app_for_ev.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = main.emit("desktop:lyric-visible-change", false);
            }
            update_tray_menu(&app_for_ev);
        }
        _ => {}
    });

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        emit_desktop_lyric_data(&app_clone);
    });

    if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main.emit("desktop:lyric-visible-change", true);
    }
    update_tray_menu(app);
    Ok(true)
}

pub fn setup_now_playing(app: &AppHandle) {
    use block2::RcBlock;
    use objc2_media_player::{
        MPRemoteCommandCenter, MPRemoteCommandEvent, MPRemoteCommandHandlerStatus,
    };
    use std::ptr::NonNull;
    unsafe {
        let commands = MPRemoteCommandCenter::sharedCommandCenter();
        for (command, action) in [
            (commands.togglePlayPauseCommand(), "toggle"),
            (commands.playCommand(), "play"),
            (commands.pauseCommand(), "pause"),
            (commands.previousTrackCommand(), "prev"),
            (commands.nextTrackCommand(), "next"),
        ] {
            let app = app.clone();
            let handler = RcBlock::new(move |_event: NonNull<MPRemoteCommandEvent>| {
                let state = app.state::<AppState>();
                let playback = state.last_playback_state.lock().unwrap();
                if !playback.native_output || !playback.has_track {
                    return MPRemoteCommandHandlerStatus::NoSuchContent;
                }
                let allowed = match action {
                    "play" => !playback.is_playing,
                    "pause" => playback.is_playing,
                    _ => true,
                };
                drop(playback);
                if allowed {
                    send_player_command(
                        &app,
                        if matches!(action, "play" | "pause") {
                            "toggle"
                        } else {
                            action
                        },
                    );
                }
                MPRemoteCommandHandlerStatus::Success
            });
            command.setEnabled(false);
            let _ = command.addTargetWithHandler(&handler);
        }
    }
}

fn update_now_playing(playback: &PlaybackState, previously_native: bool) {
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSDictionary, NSNumber, NSString};
    use objc2_media_player::{
        MPMediaItemPropertyArtist, MPMediaItemPropertyTitle, MPNowPlayingInfoCenter,
        MPNowPlayingInfoPropertyPlaybackRate, MPNowPlayingPlaybackState, MPRemoteCommandCenter,
    };
    let active = playback.has_track && playback.native_output;
    if !active && !previously_native {
        return;
    }
    unsafe {
        let commands = MPRemoteCommandCenter::sharedCommandCenter();
        for command in [
            commands.togglePlayPauseCommand(),
            commands.playCommand(),
            commands.pauseCommand(),
            commands.previousTrackCommand(),
            commands.nextTrackCommand(),
        ] {
            command.setEnabled(active);
        }
        let center = MPNowPlayingInfoCenter::defaultCenter();
        if !active {
            center.setNowPlayingInfo(None);
            center.setPlaybackState(MPNowPlayingPlaybackState::Stopped);
            return;
        }
        let title = NSString::from_str(&playback.title);
        let artist = NSString::from_str(&playback.artist);
        let rate = NSNumber::new_f64(if playback.is_playing { 1. } else { 0. });
        let values: [&AnyObject; 3] = [&title, &artist, &rate];
        let info = NSDictionary::from_slices(
            &[
                MPMediaItemPropertyTitle,
                MPMediaItemPropertyArtist,
                MPNowPlayingInfoPropertyPlaybackRate,
            ],
            &values,
        );
        center.setNowPlayingInfo(Some(&info));
        center.setPlaybackState(if playback.is_playing {
            MPNowPlayingPlaybackState::Playing
        } else {
            MPNowPlayingPlaybackState::Paused
        });
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let icon_bytes = include_bytes!("../icons/tray.png");
    let icon = tauri::image::Image::from_bytes(icon_bytes)?;
    let menu = build_tray_menu(app)?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(icon)
        .tooltip("cTunes")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => send_player_command(app, "toggle"),
            "prev" => send_player_command(app, "prev"),
            "next" => send_player_command(app, "next"),
            "lyric" => {
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    let _ = toggle_desktop_lyric_impl(&app_clone, None);
                });
            }
            "lock-lyric" => {
                let state = app.state::<AppState>();
                let locked = {
                    let cfg = state.config.lock().unwrap();
                    get_desktop_lyric_style(&cfg).locked
                };
                set_lyric_locked_impl(app, !locked);
            }
            "show" => show_main_window(app),
            "quit" => {
                let state = app.state::<AppState>();
                state.is_quitting.store(true, Ordering::SeqCst);
                set_power_save_internal(false);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

pub fn set_power_save_internal(active: bool) -> bool {
    use std::process::{Child, Command, Stdio};
    static ASSERTION: std::sync::Mutex<Option<Child>> = std::sync::Mutex::new(None);
    let mut child = ASSERTION.lock().unwrap();
    if active && child.is_none() {
        *child = Command::new("/usr/bin/caffeinate")
            .args(["-i", "-w", &std::process::id().to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .ok();
    } else if !active {
        if let Some(mut process) = child.take() {
            let _ = process.kill();
            let _ = process.wait();
        }
    }
    child.is_some()
}

pub fn start_media_server(app: &AppHandle) -> Result<String, Box<dyn std::error::Error>> {
    use tiny_http::{Header, Method, Response, Server, StatusCode};
    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let address = server.server_addr().to_ip().ok_or("无法绑定本地媒体服务")?;
    let route = format!("/media/{:032x}", rand::random::<u128>());
    let base = format!("http://{address}{route}");
    let app = app.clone();
    std::thread::Builder::new()
        .name("ctunes-media".into())
        .spawn(move || {
            for request in server.incoming_requests() {
                let app = app.clone();
                let route = route.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let header = |name: &str, value: &str| Header::from_bytes(name, value).unwrap();
                    let cors = [
                        header("Access-Control-Allow-Origin", "*"),
                        header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"),
                        header("Access-Control-Allow-Headers", "Range"),
                        header(
                            "Access-Control-Expose-Headers",
                            "Content-Range, Content-Length, Accept-Ranges",
                        ),
                    ];
                    let empty = |code| {
                        let mut res = Response::empty(StatusCode(code));
                        for h in &cors {
                            res.add_header(h.clone());
                        }
                        res
                    };
                    let (path, query) =
                        request.url().split_once('?').unwrap_or((request.url(), ""));
                    if path != route {
                        let _ = request.respond(empty(404));
                        return;
                    }
                    if request.method() == &Method::Options {
                        let _ = request.respond(empty(204));
                        return;
                    }
                    if !matches!(request.method(), Method::Get | Method::Head) {
                        let _ = request.respond(empty(405));
                        return;
                    }
                    let Some(path) =
                        url::form_urlencoded::parse(query.as_bytes()).find_map(|(key, value)| {
                            (key == "path").then(|| std::path::PathBuf::from(value.into_owned()))
                        })
                    else {
                        let _ = request.respond(empty(400));
                        return;
                    };
                    let state = app.state::<AppState>();
                    if !can_read_local_audio(&app, &state, &path) {
                        let _ = request.respond(empty(403));
                        return;
                    }
                    let Ok(mut file) = File::open(&path) else {
                        let _ = request.respond(empty(404));
                        return;
                    };
                    let Ok(meta) = file.metadata() else {
                        let _ = request.respond(empty(404));
                        return;
                    };
                    let total = meta.len();
                    let mut headers = cors.to_vec();
                    headers.push(header("Content-Type", media_mime(&path)));
                    headers.push(header("Accept-Ranges", "bytes"));
                    headers.push(header("Cache-Control", "no-store"));
                    let range = request
                        .headers()
                        .iter()
                        .find(|h| h.field.equiv("Range"))
                        .and_then(|h| h.value.as_str().strip_prefix("bytes="));
                    let (status, length) = if let Some(range) = range {
                        let Some((start, end)) = parse_byte_range(range, total) else {
                            let mut res = empty(416);
                            res.add_header(header("Content-Range", &format!("bytes */{total}")));
                            let _ = request.respond(res);
                            return;
                        };
                        if file.seek(SeekFrom::Start(start)).is_err() {
                            let _ = request.respond(empty(500));
                            return;
                        }
                        headers.push(header(
                            "Content-Range",
                            &format!("bytes {start}-{end}/{total}"),
                        ));
                        (206, end - start + 1)
                    } else {
                        (200, total)
                    };
                    let response = Response::new(
                        StatusCode(status),
                        headers,
                        file.take(length),
                        Some(length as usize),
                        None,
                    );
                    let _ = request.respond(response);
                });
            }
        })?;
    Ok(base)
}

fn media_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "m4a" => "audio/mp4",
        "mp4" => "video/mp4",
        "ec3" | "eac3" => "audio/eac3",
        "wav" => "audio/wav",
        "aac" => "audio/aac",
        "ogg" => "audio/ogg",
        _ => "application/octet-stream",
    }
}

pub fn handle_asset_protocol(
    app: &AppHandle,
    request: tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response, StatusCode};
    let uri = request.uri();
    let path = uri.path();
    let cors_headers = |builder: tauri::http::response::Builder| {
        builder
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "Accept-Ranges, Content-Range, Content-Length",
            )
    };

    if request.method() == "OPTIONS" {
        return cors_headers(Response::builder().status(StatusCode::NO_CONTENT))
            .body(vec![])
            .unwrap();
    }

    if let Some(filename) = path.strip_prefix("/font/") {
        if !fonts::is_valid_font_filename(filename) {
            return cors_headers(Response::builder().status(StatusCode::NOT_FOUND))
                .body(vec![])
                .unwrap();
        }
        let state = app.state::<AppState>();
        let font_path = fonts::fonts_dir(&state.data_dir).join(filename);
        return match fs::read(font_path) {
            Ok(bytes) => cors_headers(
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "font/woff2")
                    .header(header::CACHE_CONTROL, "public, max-age=31536000"),
            )
            .body(bytes)
            .unwrap(),
            Err(_) => cors_headers(Response::builder().status(StatusCode::NOT_FOUND))
                .body(vec![])
                .unwrap(),
        };
    }

    if path == "/cover" {
        let query = uri.query().unwrap_or("");
        let encoded_path = query.split('&').find_map(|kv| kv.strip_prefix("path="));
        let Some(encoded_path) = encoded_path else {
            return cors_headers(Response::builder().status(StatusCode::BAD_REQUEST))
                .body(vec![])
                .unwrap();
        };
        let Ok(decoded_path) = percent_encoding::percent_decode_str(encoded_path).decode_utf8()
        else {
            return cors_headers(Response::builder().status(StatusCode::BAD_REQUEST))
                .body(vec![])
                .unwrap();
        };
        let file_path = Path::new(decoded_path.as_ref());
        let state = app.state::<AppState>();
        if !can_read_local_audio(app, &state, file_path) {
            return cors_headers(Response::builder().status(StatusCode::FORBIDDEN))
                .body(vec![])
                .unwrap();
        }
        return match crate::audio_metadata::read_cover(file_path) {
            Some((mime, bytes)) => cors_headers(
                Response::builder()
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
                    .header(header::CACHE_CONTROL, "private, no-cache"),
            )
            .body(bytes)
            .unwrap(),
            None => cors_headers(Response::builder().status(StatusCode::NOT_FOUND))
                .body(vec![])
                .unwrap(),
        };
    }

    cors_headers(Response::builder().status(StatusCode::NOT_FOUND))
        .body(vec![])
        .unwrap()
}

fn parse_byte_range(range_spec: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let (raw_start, raw_end) = range_spec.split_once('-')?;
    let raw_start = raw_start.trim();
    let raw_end = raw_end.trim();
    if raw_start.is_empty() {
        let suffix = raw_end.parse::<u64>().ok().filter(|&n| n > 0)?;
        let len = suffix.min(total);
        return Some((total - len, total - 1));
    }
    let start = raw_start.parse::<u64>().ok()?;
    if start >= total {
        return None;
    }
    let max_end = total - 1;
    let end = if raw_end.is_empty() {
        max_end
    } else {
        raw_end.parse::<u64>().ok()?.min(max_end)
    };
    (start <= end).then_some((start, end))
}

#[tauri::command]
pub fn desktop_sync_playback_state(
    app: AppHandle,
    state: State<'_, AppState>,
    playback: PlaybackState,
) {
    let next_title = format_playback_title(&playback, 120);
    let title_changed = {
        let mut last = state.last_playback_state.lock().unwrap();
        let prev_title = format_playback_title(&last, 120);
        let previously_native = last.native_output;
        *last = playback.clone();
        drop(last);
        update_now_playing(&playback, previously_native);
        prev_title != next_title
    };
    if title_changed {
        if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            let _ = win.set_title(&next_title);
        }
    }
    update_tray_menu(&app);
}

#[tauri::command]
pub async fn desktop_toggle_lyric(app: AppHandle, visible: Option<bool>) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || toggle_desktop_lyric_impl(&app, visible))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn desktop_update_lyric(app: AppHandle, state: State<'_, AppState>, payload: LyricPayload) {
    *state.last_lyric_payload.lock().unwrap() = payload;
    emit_desktop_lyric_data(&app);
}

#[tauri::command]
pub fn desktop_update_lyric_style(app: AppHandle, state: State<'_, AppState>, style: Value) {
    update_lyric_style_patch(&state, &style);
    emit_desktop_lyric_data(&app);
}

#[tauri::command]
pub fn desktop_set_lyric_locked(app: AppHandle, locked: bool) -> bool {
    set_lyric_locked_impl(&app, locked)
}

#[tauri::command]
pub fn desktop_get_lyric_data(state: State<'_, AppState>) -> DesktopLyricEventData {
    build_lyric_event_data(&state)
}

#[tauri::command]
pub fn desktop_fit_lyric_height(app: AppHandle, state: State<'_, AppState>, height: f64) {
    if !height.is_finite() || height <= 0.0 {
        return;
    }
    let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) else {
        return;
    };
    let scale = win.scale_factor().unwrap_or(1.0);
    let Ok(cur_size) = win.inner_size() else {
        return;
    };
    let Ok(cur_pos) = win.outer_position() else {
        return;
    };
    let cur_w = cur_size.width as f64 / scale;
    let cur_h = cur_size.height as f64 / scale;
    let cur_y = cur_pos.y as f64 / scale;
    let base_h = *state.lyric_base_height.lock().unwrap() as f64;
    let target_min = height.ceil().clamp(76.0, 300.0);
    let target_h = base_h.max(target_min);
    let (wa_y, wa_h) = win
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let s = m.scale_factor();
            let wa = m.work_area();
            (wa.position.y as f64 / s, wa.size.height as f64 / s)
        })
        .unwrap_or((0.0, 1080.0));
    let clamped_h = target_h.min(320.0).min(wa_h.max(76.0));
    let clamped_min = target_min.min(clamped_h);

    if (cur_h - clamped_h).abs() <= 1.0 {
        let _ = win.set_min_size(Some(LogicalSize::new(360.0, clamped_min)));
        return;
    }
    let center_y = cur_y + cur_h / 2.0;
    let max_top = wa_y + wa_h - clamped_h;
    let next_y = (center_y - clamped_h / 2.0).round().clamp(wa_y, max_top);

    *state.lyric_programmatic_resize.lock().unwrap() = Some(ProgrammaticResize {
        height: clamped_h.round() as u32,
        expires_at: Instant::now() + Duration::from_millis(400),
    });
    let _ = win.set_min_size(Some(LogicalSize::new(360.0, clamped_min)));
    let _ = win.set_size(LogicalSize::new(cur_w, clamped_h));
    let _ = win.set_position(LogicalPosition::new(cur_pos.x as f64 / scale, next_y));
}

#[tauri::command]
pub fn desktop_set_lyric_ignore_mouse(app: AppHandle, ignore: bool) {
    if let Some(win) = app.get_webview_window(LYRIC_WINDOW_LABEL) {
        let _ = win.set_ignore_cursor_events(ignore);
    }
}

#[tauri::command]
pub fn desktop_player_command(app: AppHandle, cmd: String) {
    send_player_command(&app, &cmd);
}

#[tauri::command]
pub fn app_set_power_save(state: State<'_, AppState>, active: bool) -> bool {
    state.power_save_active.store(active, Ordering::SeqCst);
    set_power_save_internal(active)
}

#[tauri::command]
pub fn app_relaunch(app: AppHandle, state: State<'_, AppState>) {
    state.is_quitting.store(true, Ordering::SeqCst);
    set_power_save_internal(false);
    app.restart();
}

#[tauri::command]
pub fn app_open_external(app: AppHandle, url: String) -> bool {
    if let Ok(parsed) = url::Url::parse(&url) {
        if parsed.scheme() == "https" || parsed.scheme() == "http" {
            let _ = app.opener().open_url(parsed.as_str(), None::<&str>);
            return true;
        }
    }
    false
}

#[tauri::command]
pub fn window_minimize(app: AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.minimize();
    }
}

#[tauri::command]
pub fn window_toggle_maximize(app: AppHandle) -> bool {
    let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return false;
    };
    let is_max = win.is_maximized().unwrap_or(false);
    if is_max {
        let _ = win.unmaximize();
    } else {
        let _ = win.maximize();
    }
    let next = win.is_maximized().unwrap_or(!is_max);
    let _ = win.emit("window:maximized-change", next);
    next
}

#[tauri::command]
pub fn window_is_maximized(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub scale_factor: f64,
    pub width: f64,
    pub height: f64,
    pub avail_width: f64,
    pub avail_height: f64,
}

pub fn monitor_display_info(monitor: &tauri::Monitor) -> DisplayInfo {
    let scale = monitor.scale_factor().max(0.5);
    let size = monitor.size();
    let wa = monitor.work_area();
    DisplayInfo {
        scale_factor: scale,
        width: size.width as f64 / scale,
        height: size.height as f64 / scale,
        avail_width: wa.size.width as f64 / scale,
        avail_height: wa.size.height as f64 / scale,
    }
}

// Work area and window constraints here use logical pixels, including the taskbar inset.
pub fn main_window_sizes(width: f64, height: f64) -> (LogicalSize<f64>, LogicalSize<f64>) {
    let minimum = LogicalSize::new(
        width.floor().clamp(1.0, 840.0),
        height.floor().clamp(1.0, 560.0),
    );
    let (w, h) = if width >= 1700.0 && height >= 960.0 {
        (1280.0, 840.0)
    } else {
        (1160.0, 780.0)
    };
    let initial = LogicalSize::new(
        (width * 0.92).floor().clamp(minimum.width, w),
        (height * 0.92).floor().clamp(minimum.height, h),
    );
    (initial, minimum)
}

pub fn sync_main_display(
    win: &tauri::WebviewWindow,
    previous: &std::sync::Mutex<Option<DisplayInfo>>,
) {
    let Some(monitor) = win.current_monitor().ok().flatten() else {
        return;
    };
    let info = monitor_display_info(&monitor);
    {
        let mut last = previous.lock().unwrap();
        if last.as_ref() == Some(&info) {
            return;
        }
        *last = Some(info.clone());
    }
    // Release the lock before resizing, which can trigger another window event.
    let (_, minimum) = main_window_sizes(info.avail_width, info.avail_height);
    let _ = win.set_min_size(Some(minimum));
    let _ = win.emit("window:display-change", &info);
    if win.is_maximized().unwrap_or(true) || win.is_minimized().unwrap_or(true) {
        return;
    }
    let Ok(size) = win.inner_size() else { return };
    let area = monitor.work_area();
    if size.width > area.size.width || size.height > area.size.height {
        let fitted = tauri::PhysicalSize::new(
            size.width.min(area.size.width),
            size.height.min(area.size.height),
        );
        let _ = win.set_size(fitted);
        if let Ok(mut pos) = win.outer_position() {
            let origin = area.position;
            pos.x = pos
                .x
                .clamp(origin.x, origin.x + (area.size.width - fitted.width) as i32);
            pos.y = pos.y.clamp(
                origin.y,
                origin.y + (area.size.height - fitted.height) as i32,
            );
            let _ = win.set_position(pos);
        }
    }
}

#[tauri::command]
pub fn window_get_display_info(app: AppHandle) -> Option<DisplayInfo> {
    let win = app.get_webview_window(MAIN_WINDOW_LABEL)?;
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())?;
    Some(monitor_display_info(&monitor))
}

#[tauri::command]
pub fn window_set_zoom(app: AppHandle, factor: f64) -> Result<f64, String> {
    let clamped = if factor.is_finite() {
        factor.clamp(0.9, 1.5)
    } else {
        1.0
    };
    let win = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "主窗口不存在".to_string())?;
    win.set_zoom(clamped)
        .map_err(|err| format!("设置界面缩放失败：{err}"))?;
    Ok(clamped)
}

#[tauri::command]
pub fn window_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.close();
    }
}

#[cfg(test)]
mod tests {
    use super::{format_playback_title, main_window_sizes, parse_byte_range};
    use crate::config::PlaybackState;

    #[test]
    fn formats_playback_title_for_menu_bar() {
        let state = |title: &str, artist: &str| PlaybackState {
            title: title.into(),
            artist: artist.into(),
            is_playing: true,
            ..Default::default()
        };
        assert_eq!(format_playback_title(&state("", ""), 120), "cTunes");
        assert_eq!(format_playback_title(&state("  ", "歌手"), 120), "cTunes");
        assert_eq!(format_playback_title(&state("cTunes", ""), 120), "cTunes");
        assert_eq!(
            format_playback_title(&state("无始无终", ""), 120),
            "无始无终"
        );
        assert_eq!(
            format_playback_title(&state("无始无终", "TC"), 120),
            "无始无终 - TC"
        );
        assert_eq!(
            format_playback_title(&state(" 无始无终 ", " TC "), 120),
            "无始无终 - TC"
        );
        assert_eq!(
            format_playback_title(&state("一二三四五六", ""), 4),
            "一二三四"
        );
    }

    #[test]
    fn startup_and_minimum_fit_the_work_area_at_fractional_dpi() {
        for (width, height) in [
            (1920.0, 1032.0),
            (1366.0, 728.0),
            (1097.14, 569.14),
            (960.0, 492.0),
            (768.0, 384.0),
            (682.67, 336.0),
        ] {
            let (size, minimum) = main_window_sizes(width, height);
            assert!(minimum.width <= size.width && size.width <= width);
            assert!(minimum.height <= size.height && size.height <= height);
            assert_eq!(minimum.width, width.floor().min(840.0));
            assert_eq!(minimum.height, height.floor().min(560.0));
        }
        let (size, _) = main_window_sizes(1920.0, 1032.0);
        assert_eq!((size.width, size.height), (1280.0, 840.0));
    }

    #[test]
    fn parses_open_closed_and_suffix_byte_ranges() {
        assert_eq!(parse_byte_range("0-", 100), Some((0, 99)));
        assert_eq!(parse_byte_range("90-", 100), Some((90, 99)));
        assert_eq!(parse_byte_range("10-20", 100), Some((10, 20)));
        assert_eq!(parse_byte_range("10-90", 100), Some((10, 90)));
        assert_eq!(parse_byte_range("-16", 100), Some((84, 99)));
        assert_eq!(parse_byte_range("-50", 100), Some((50, 99)));
        assert_eq!(parse_byte_range("-0", 100), None);
        assert_eq!(parse_byte_range("100-", 100), None);
        assert_eq!(parse_byte_range("20-10", 100), None);
        assert_eq!(parse_byte_range("0-", 0), None);
    }
}
