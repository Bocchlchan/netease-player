mod audio_metadata;
mod cloud;
mod config;
mod crypto_util;
mod desktop;
mod downloads;
mod fingerprint;
mod fonts;
mod hifi_audio;
mod hifi_dsp;
mod hotkeys;
mod library;
mod lyrics;
mod lyrics_crypto;
mod ncm_file;
mod netease;
mod session_import;
mod sound_effect;
mod taskbar;
mod unblock;
mod updater;
mod xeapi;

use config::{
    build_http_client, get_video_decode_mode, load_cookies_map, read_json_object,
    resolve_data_dir, AppState, CONFIG_FILE,
};
use desktop::{
    handle_asset_protocol, set_power_save_internal, setup_tray, show_main_window,
    MAIN_WINDOW_LABEL,
};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, RwLock};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

fn build_browser_args(video_decode_mode: &str) -> String {
    let mut args = vec![
        "--enable-gpu-rasterization".to_string(),
        "--enable-gpu-compositing".to_string(),
        "--ignore-gpu-blocklist".to_string(),
        "--enable-webgl".to_string(),
        "--disable-renderer-backgrounding".to_string(),
        "--disable-background-timer-throttling".to_string(),
        "--disable-backgrounding-occluded-windows".to_string(),
        "--autoplay-policy=no-user-gesture-required".to_string(),
    ];
    #[cfg(windows)]
    args.push("--use-angle=d3d11".into());
    if video_decode_mode == "software" {
        args.push("--disable-accelerated-video-decode".into());
        args.push("--enable-features=CanvasOopRasterization".into());
        args.push("--disable-features=D3D11VideoDecoder,MediaFoundationVideoDecoder".into());
    } else {
        args.push("--enable-accelerated-video-decode".into());
        args.push(
            "--enable-features=CanvasOopRasterization,D3D11VideoDecoder,DirectCompositionUseNV12DecodeSwapChain".into(),
        );
    }
    args.join(" ")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = resolve_data_dir();
    let initial_cfg = read_json_object(&data_dir, CONFIG_FILE);
    let initial_cookies = load_cookies_map(&data_dir);
    let startup_mode = get_video_decode_mode(&initial_cfg);
    let http_client = build_http_client();
    let browser_args = build_browser_args(&startup_mode);

    let state = AppState {
        data_dir,
        startup_video_decode_mode: startup_mode.clone(),
        startup_browser_args: browser_args.clone(),
        config: Mutex::new(initial_cfg),
        cookies: Mutex::new(initial_cookies),
        http: RwLock::new(http_client),
        is_quitting: AtomicBool::new(false),
        power_save_active: AtomicBool::new(false),
        active_downloads: Mutex::new(HashMap::new()),
        last_playback_state: Mutex::new(Default::default()),
        last_lyric_payload: Mutex::new(Default::default()),
        lyric_base_height: Mutex::new(124),
        lyric_programmatic_resize: Mutex::new(None),
        dropped_files: Mutex::new(HashSet::new()),
        font_lock: tokio::sync::Mutex::new(()),
    };

    tauri::Builder::default()
        .manage(state)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("ctunes-asset", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(handle_asset_protocol(&app, req));
            });
        })
        .setup(move |app| {
            let primary = app.primary_monitor().ok().flatten();
            let display = primary.as_ref().map(desktop::monitor_display_info);
            let (initial, minimum) = display
                .as_ref()
                .map(|d| desktop::main_window_sizes(d.avail_width, d.avail_height))
                .unwrap_or_else(|| desktop::main_window_sizes(1440.0, 900.0));

            let mut win_builder = WebviewWindowBuilder::new(
                app,
                MAIN_WINDOW_LABEL,
                WebviewUrl::App("index.html".into()),
            )
            .title("cTunes")
            .decorations(false)
            .inner_size(initial.width, initial.height)
            .min_inner_size(minimum.width, minimum.height)
            .additional_browser_args(&browser_args);

            win_builder = if let (Some(monitor), Some(d)) = (&primary, &display) {
                let origin = monitor.work_area().position;
                win_builder.position(
                    origin.x as f64 / d.scale_factor + (d.avail_width - initial.width) / 2.0,
                    origin.y as f64 / d.scale_factor + (d.avail_height - initial.height) / 2.0,
                )
            } else {
                win_builder.center()
            };

            let win = win_builder.build()?;
            taskbar::setup_thumbar_buttons(app.handle(), &win);
            let app_handle = app.handle().clone();
            let win_for_ev = win.clone();
            let last_display = Mutex::new(display);
            win.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let state = app_handle.state::<AppState>();
                    let is_quitting = state.is_quitting.load(Ordering::SeqCst);
                    let close_to_tray = state
                        .config
                        .lock()
                        .unwrap()
                        .get("closeToTray")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    if !is_quitting && close_to_tray {
                        api.prevent_close();
                        let _ = win_for_ev.hide();
                    }
                }
                WindowEvent::Resized(_) => {
                    desktop::sync_main_display(&win_for_ev, &last_display);
                    if let Ok(max) = win_for_ev.is_maximized() {
                        let _ = win_for_ev.emit("window:maximized-change", max);
                    }
                }
                WindowEvent::ScaleFactorChanged { .. }
                | WindowEvent::Moved(_)
                | WindowEvent::Focused(true) => {
                    desktop::sync_main_display(&win_for_ev, &last_display);
                }
                WindowEvent::Destroyed => {
                    set_power_save_internal(false);
                }
                _ => {}
            });

            let _ = setup_tray(app.handle());
            hotkeys::init_hotkeys(app.handle(), &app.state::<AppState>());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            config::desktop_get_config,
            config::desktop_update_config,
            config::desktop_get_gpu_status,
            config::desktop_get_cache_size,
            config::desktop_clear_cache,
            fonts::fonts_prepare,
            netease::netease_clear_cookies,
            netease::netease_list_saved_accounts,
            netease::netease_save_current_account,
            netease::netease_switch_account,
            netease::netease_remove_saved_account,
            netease::netease_get_csrf,
            netease::netease_export_cookie,
            netease::netease_import_cookie,
            netease::netease_open_web_login,
            netease::netease_post,
            netease::netease_eapi_post,
            netease::netease_get_check_token,
            netease::netease_refresh_login_token,
            netease::netease_upload_image_nos,
            xeapi::netease_xeapi_post,
            session_import::netease_import_official_session,
            fingerprint::audio_encode_fingerprint,
            sound_effect::netease_decode_sound_effect,
            unblock::unblock_resolve,
            library::netease_get_download_dir,
            library::netease_choose_download_dir,
            library::netease_get_local_music_dirs,
            library::netease_add_local_music_dir,
            library::netease_remove_local_music_dir,
            library::netease_list_local_music,
            library::netease_show_item_in_folder,
            downloads::netease_delete_download,
            downloads::netease_repair_download_metadata,
            library::netease_read_local_lyrics,
            library::netease_open_download_dir,
            library::desktop_save_image,
            library::desktop_save_text_file,
            library::netease_inspect_local_files,
            downloads::netease_cancel_download,
            downloads::netease_download,
            cloud::netease_pick_cloud_audio_files,
            cloud::netease_upload_nos_file,
            updater::app_check_update,
            updater::app_download_update,
            updater::app_install_update,
            updater::app_download_and_open_update,
            lyrics::lyric_read_local_lrc,
            lyrics::lyric_scrape_external,
            lyrics::lyric_translate_bing,
            desktop::desktop_sync_playback_state,
            desktop::desktop_toggle_lyric,
            desktop::desktop_update_lyric,
            desktop::desktop_update_lyric_style,
            desktop::desktop_set_lyric_locked,
            desktop::desktop_get_lyric_data,
            desktop::desktop_fit_lyric_height,
            desktop::desktop_set_lyric_ignore_mouse,
            desktop::desktop_player_command,
            desktop::app_set_power_save,
            desktop::app_relaunch,
            desktop::app_open_external,
            desktop::window_minimize,
            desktop::window_toggle_maximize,
            desktop::window_is_maximized,
            desktop::window_get_display_info,
            desktop::window_set_zoom,
            desktop::window_set_mini_mode,
            desktop::window_close,
            hifi_audio::hifi_list_output_devices,
            hifi_audio::hifi_play,
            hifi_audio::hifi_preload,
            hifi_audio::hifi_clear_preload,
            hifi_audio::hifi_pause,
            hifi_audio::hifi_resume,
            hifi_audio::hifi_stop,
            hifi_audio::hifi_seek,
            hifi_audio::hifi_set_volume,
            hifi_audio::hifi_set_eq,
            hifi_audio::hifi_set_bit_perfect,
            hifi_audio::hifi_set_loudness_normalize,
            hifi_audio::hifi_set_fx,
            hifi_audio::spectrogram::hifi_analyze_track,
            hifi_audio::spectrogram::hifi_cancel_analysis,
            hotkeys::desktop_get_hotkeys,
            hotkeys::desktop_set_hotkeys,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
