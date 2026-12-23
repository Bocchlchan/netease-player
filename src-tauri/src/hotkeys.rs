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

fn parse_shortcut(raw: &str) -> Option<tauri_plugin_global_shortcut::Shortcut> {
    use tauri_plugin_global_shortcut::{Code, Shortcut};

    let parts = raw
        .split('+')
        .map(|part| match part.trim().to_ascii_lowercase().as_str() {
            "win" => "Super".to_owned(),
            "plus" => "Equal".to_owned(),
            "medianext" => "MediaTrackNext".to_owned(),
            "mediaprev" => "MediaTrackPrevious".to_owned(),
            _ => part.trim().to_owned(),
        })
        .collect::<Vec<_>>();
    let shortcut = parts.join("+").parse::<Shortcut>().ok()?;
    if shortcut.mods.is_empty()
        && !matches!(
            shortcut.key,
            Code::MediaPlayPause | Code::MediaTrackNext | Code::MediaTrackPrevious
        )
    {
        return None;
    }
    Some(shortcut)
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

fn apply(app: &AppHandle, config: &HotkeyConfig) -> Vec<String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

    let shortcuts = app.global_shortcut();
    let bindings = binding_entries(config);
    if shortcuts.unregister_all().is_err() {
        return bindings
            .iter()
            .map(|(field, _, _)| (*field).into())
            .collect();
    }
    if !config.enabled {
        return Vec::new();
    }

    let mut conflicts = Vec::new();
    for (field, command, raw) in bindings {
        if raw.trim().is_empty() {
            continue;
        }
        let registered = parse_shortcut(raw).is_some_and(|shortcut| {
            shortcuts
                .on_shortcut(shortcut, move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        crate::desktop::send_player_command(app, command);
                    }
                })
                .is_ok()
        });
        if !registered {
            conflicts.push(field.into());
        }
    }
    conflicts
}

pub fn init_hotkeys(app: &AppHandle, state: &AppState) {
    let cfg = {
        let guard = state.config.lock().unwrap();
        get_hotkey_config(&guard)
    };
    let _ = apply(app, &cfg);
}

#[tauri::command]
pub fn desktop_get_hotkeys(state: State<'_, AppState>) -> HotkeyStatus {
    let config = {
        let guard = state.config.lock().unwrap();
        get_hotkey_config(&guard)
    };
    HotkeyStatus {
        supported: true,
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
    let conflicts = apply(&app, &config);
    HotkeyStatus {
        supported: true,
        config,
        conflicts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_global_accelerators() {
        use tauri_plugin_global_shortcut::{Code, Modifiers};

        let shortcut = parse_shortcut("Ctrl+Alt+Space").unwrap();
        assert_eq!(shortcut.mods, Modifiers::CONTROL | Modifiers::ALT);
        assert_eq!(shortcut.key, Code::Space);
        assert_eq!(parse_shortcut("Win+Plus").unwrap().key, Code::Equal);
        assert_eq!(parse_shortcut("Alt+Left").unwrap().key, Code::ArrowLeft);
        assert!(parse_shortcut("Space").is_none());
        assert!(parse_shortcut("MediaPlayPause").is_some());
    }
}
