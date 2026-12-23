use crate::config::{get_hotkey_config, save_hotkey_config, AppState, HotkeyConfig};
use serde::Serialize;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub supported: bool,
    pub config: HotkeyConfig,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsedAccelerator {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub meta: bool,
    pub vk: u32,
}

pub fn parse_accelerator(raw: &str) -> Option<ParsedAccelerator> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut meta = false;
    let mut key_token: Option<&str> = None;

    for part in trimmed.split('+') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        match p.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            "win" | "super" | "meta" | "cmd" | "command" => meta = true,
            _ => {
                if key_token.is_some() {
                    return None;
                }
                key_token = Some(p);
            }
        }
    }

    let token = key_token?;
    let vk = parse_vk(token)?;
    let is_media_key = matches!(vk, 0xB0 | 0xB1 | 0xB2 | 0xB3 | 0xAD | 0xAE | 0xAF);
    if !is_media_key && !ctrl && !alt && !shift && !meta {
        return None;
    }
    Some(ParsedAccelerator {
        ctrl,
        alt,
        shift,
        meta,
        vk,
    })
}

fn parse_vk(token: &str) -> Option<u32> {
    if token.len() == 1 {
        let ch = token.bytes().next()?.to_ascii_uppercase();
        if ch.is_ascii_uppercase() || ch.is_ascii_digit() {
            return Some(ch as u32);
        }
        return match ch {
            b'-' => Some(0xBD),
            b'=' => Some(0xBB),
            b',' => Some(0xBC),
            b'.' => Some(0xBE),
            b'/' => Some(0xBF),
            b';' => Some(0xBA),
            b'\'' => Some(0xDE),
            b'[' => Some(0xDB),
            b']' => Some(0xDD),
            b'\\' => Some(0xDC),
            b'`' => Some(0xC0),
            _ => None,
        };
    }

    let lower = token.to_ascii_lowercase();
    if let Some(num_str) = lower.strip_prefix('f') {
        if let Ok(n) = num_str.parse::<u32>() {
            if (1..=24).contains(&n) {
                return Some(0x70 + (n - 1));
            }
        }
    }

    match lower.as_str() {
        "space" => Some(0x20),
        "enter" | "return" => Some(0x0D),
        "tab" => Some(0x09),
        "esc" | "escape" => Some(0x1B),
        "backspace" => Some(0x08),
        "left" | "arrowleft" => Some(0x25),
        "up" | "arrowup" => Some(0x26),
        "right" | "arrowright" => Some(0x27),
        "down" | "arrowdown" => Some(0x28),
        "insert" => Some(0x2D),
        "delete" | "del" => Some(0x2E),
        "home" => Some(0x24),
        "end" => Some(0x23),
        "pageup" => Some(0x21),
        "pagedown" => Some(0x22),
        "plus" | "equal" => Some(0xBB),
        "minus" => Some(0xBD),
        "comma" => Some(0xBC),
        "period" => Some(0xBE),
        "slash" => Some(0xBF),
        "semicolon" => Some(0xBA),
        "quote" => Some(0xDE),
        "bracketleft" => Some(0xDB),
        "bracketright" => Some(0xDD),
        "backslash" => Some(0xDC),
        "backquote" => Some(0xC0),
        "mediaplaypause" => Some(0xB3),
        "mediastop" => Some(0xB2),
        "medianext" | "mediatracknext" => Some(0xB0),
        "mediaprev" | "mediatrackprevious" => Some(0xB1),
        "audiovolumemute" => Some(0xAD),
        "audiovolumedown" => Some(0xAE),
        "audiovolumeup" => Some(0xAF),
        _ => None,
    }
}

fn binding_entries(cfg: &HotkeyConfig) -> [(&'static str, &'static str, &str); 8] {
    [
        ("togglePlay", "toggle", &cfg.toggle_play),
        ("prevTrack", "prev", &cfg.prev_track),
        ("nextTrack", "next", &cfg.next_track),
        ("toggleLyric", "toggleLyric", &cfg.toggle_lyric),
        ("toggleLike", "toggleLike", &cfg.toggle_like),
        ("volUp", "volUp", &cfg.vol_up),
        ("volDown", "volDown", &cfg.vol_down),
        ("cycleFx", "cycleFx", &cfg.cycle_fx),
    ]
}

#[cfg(windows)]
mod imp {
    use super::*;
    use crate::desktop::send_player_command;
    use std::sync::mpsc::{self, Sender};
    use std::sync::{Mutex, OnceLock};
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
        MOD_SHIFT, MOD_WIN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetMessageW, PostThreadMessageW, MSG, WM_APP, WM_HOTKEY, WM_QUIT,
    };

    const WM_APP_RELOAD: u32 = WM_APP + 42;

    struct ReloadJob {
        config: HotkeyConfig,
        reply: Sender<Vec<String>>,
    }

    struct Controller {
        thread_id: u32,
        pending: Mutex<Option<ReloadJob>>,
    }

    static CONTROLLER: OnceLock<Result<Controller, String>> = OnceLock::new();

    fn to_modifiers(p: ParsedAccelerator) -> HOT_KEY_MODIFIERS {
        let mut mods = MOD_NOREPEAT;
        if p.ctrl {
            mods |= MOD_CONTROL;
        }
        if p.alt {
            mods |= MOD_ALT;
        }
        if p.shift {
            mods |= MOD_SHIFT;
        }
        if p.meta {
            mods |= MOD_WIN;
        }
        mods
    }

    fn apply_bindings(registered: &mut Vec<(i32, &'static str)>, cfg: &HotkeyConfig) -> Vec<String> {
        // SAFETY: only called from the dedicated hotkey thread that owns these IDs.
        unsafe {
            for (id, _) in registered.drain(..) {
                let _ = UnregisterHotKey(None, id);
            }
            if !cfg.enabled {
                return Vec::new();
            }
            let mut conflicts = Vec::new();
            for (idx, (field, cmd, raw)) in binding_entries(cfg).iter().enumerate() {
                if raw.trim().is_empty() {
                    continue;
                }
                let Some(parsed) = parse_accelerator(raw) else {
                    conflicts.push((*field).to_string());
                    continue;
                };
                let id = (idx as i32) + 1;
                if RegisterHotKey(None, id, to_modifiers(parsed), parsed.vk).is_ok() {
                    registered.push((id, *cmd));
                } else {
                    conflicts.push((*field).to_string());
                }
            }
            conflicts
        }
    }

    fn ensure_thread(app: &AppHandle) -> Result<&'static Controller, String> {
        CONTROLLER
            .get_or_init(|| {
                let app_handle = app.clone();
                let (ready_tx, ready_rx) = mpsc::channel::<u32>();
                std::thread::Builder::new()
                    .name("ctunes-hotkeys".into())
                    .spawn(move || {
                        let mut msg = MSG::default();
                        // SAFETY: PeekMessage/GetMessage creates the thread message queue; here we
                        // call GetMessageW after signaling tid, so PostThreadMessageW is retried by caller if needed.
                        let tid = unsafe { GetCurrentThreadId() };
                        let _ = ready_tx.send(tid);
                        let mut registered: Vec<(i32, &'static str)> = Vec::new();
                        unsafe {
                            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                                if msg.message == WM_APP_RELOAD {
                                    if let Some(Ok(ctrl)) = CONTROLLER.get() {
                                        let job = ctrl.pending.lock().ok().and_then(|mut g| g.take());
                                        if let Some(job) = job {
                                            let conflicts = apply_bindings(&mut registered, &job.config);
                                            let _ = job.reply.send(conflicts);
                                        }
                                    }
                                } else if msg.message == WM_HOTKEY {
                                    let id = msg.wParam.0 as i32;
                                    if let Some((_, cmd)) = registered.iter().find(|(rid, _)| *rid == id) {
                                        send_player_command(&app_handle, cmd);
                                    }
                                } else if msg.message == WM_QUIT {
                                    break;
                                }
                            }
                            for (id, _) in registered.drain(..) {
                                let _ = UnregisterHotKey(None, id);
                            }
                        }
                    })
                    .map_err(|e| format!("无法启动全局热键线程：{e}"))?;
                let tid = ready_rx
                    .recv()
                    .map_err(|_| "全局热键线程初始化失败".to_string())?;
                Ok(Controller {
                    thread_id: tid,
                    pending: Mutex::new(None),
                })
            })
            .as_ref()
            .map_err(Clone::clone)
    }

    pub fn apply(app: &AppHandle, config: HotkeyConfig) -> Vec<String> {
        let Ok(ctrl) = ensure_thread(app) else {
            return Vec::new();
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        if let Ok(mut slot) = ctrl.pending.lock() {
            *slot = Some(ReloadJob {
                config,
                reply: reply_tx,
            });
        } else {
            return Vec::new();
        }
        // Retry briefly in case the hotkey thread hasn't created its message queue yet.
        let mut posted = false;
        for _ in 0..20 {
            // SAFETY: posting a custom WM_APP message to our own hotkey thread.
            if unsafe { PostThreadMessageW(ctrl.thread_id, WM_APP_RELOAD, WPARAM(0), LPARAM(0)) }
                .is_ok()
            {
                posted = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        if !posted {
            return Vec::new();
        }
        reply_rx
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap_or_default()
    }

    pub fn is_supported() -> bool {
        true
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn apply(_app: &AppHandle, _config: HotkeyConfig) -> Vec<String> {
        Vec::new()
    }
    pub fn is_supported() -> bool {
        false
    }
}

pub fn init_hotkeys(app: &AppHandle, state: &AppState) {
    let cfg = {
        let guard = state.config.lock().unwrap();
        get_hotkey_config(&guard)
    };
    let _ = imp::apply(app, cfg);
}

#[tauri::command]
pub fn desktop_get_hotkeys(state: State<'_, AppState>) -> HotkeyStatus {
    let config = {
        let guard = state.config.lock().unwrap();
        get_hotkey_config(&guard)
    };
    HotkeyStatus {
        supported: imp::is_supported(),
        config,
        conflicts: Vec::new(),
    }
}

#[tauri::command]
pub fn desktop_set_hotkeys(
    app: AppHandle,
    state: State<'_, AppState>,
    config: HotkeyConfig,
) -> HotkeyStatus {
    save_hotkey_config(&state, &config);
    let conflicts = imp::apply(&app, config.clone());
    HotkeyStatus {
        supported: imp::is_supported(),
        config,
        conflicts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_global_accelerators() {
        let p = parse_accelerator("Ctrl+Alt+Space").unwrap();
        assert!(p.ctrl && p.alt && !p.shift && !p.meta);
        assert_eq!(p.vk, 0x20);

        let p2 = parse_accelerator("ctrl + shift + f9").unwrap();
        assert!(p2.ctrl && p2.shift && !p2.alt);
        assert_eq!(p2.vk, 0x78);

        let p3 = parse_accelerator("Alt+Left").unwrap();
        assert!(p3.alt && p3.vk == 0x25);

        // Plain non-media keys without modifiers must be rejected so typing isn't hijacked.
        assert!(parse_accelerator("Space").is_none());
        assert!(parse_accelerator("A").is_none());
        assert!(parse_accelerator("").is_none());
        // Media keys may be bound without modifiers.
        assert!(parse_accelerator("MediaPlayPause").is_some());
    }
}
