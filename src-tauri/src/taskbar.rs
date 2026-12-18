#[cfg(windows)]
mod imp {
    use crate::desktop::send_player_command;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use std::sync::{Mutex, OnceLock};
    use tauri::{AppHandle, WebviewWindow};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HBITMAP,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        ITaskbarList3, TaskbarList, THBN_CLICKED, THUMBBUTTON, THUMBBUTTONFLAGS,
        THUMBBUTTONMASK, THB_FLAGS, THB_ICON, THB_TOOLTIP,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, CreateIconIndirect, SetWindowLongPtrW, GWLP_WNDPROC, HICON, ICONINFO,
        WM_COMMAND, WNDPROC,
    };

    const BTN_PREV: u32 = 41001;
    const BTN_TOGGLE: u32 = 41002;
    const BTN_NEXT: u32 = 41003;

    #[derive(Clone, Copy)]
    struct ThumbarSnapshot {
        hwnd: isize,
        added: bool,
        last_playing: Option<bool>,
        icon_prev: isize,
        icon_play: isize,
        icon_pause: isize,
        icon_next: isize,
    }

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    // Read lock-free on every Win32 message to avoid drag lag and re-entrant deadlocks.
    static ORIG_WNDPROC: AtomicIsize = AtomicIsize::new(0);
    static STATE: Mutex<Option<ThumbarSnapshot>> = Mutex::new(None);

    fn encode_tooltip(text: &str) -> [u16; 260] {
        let mut buf = [0u16; 260];
        for (i, ch) in text.encode_utf16().take(259).enumerate() {
            buf[i] = ch;
        }
        buf
    }

    fn make_icon(kind: &str) -> HICON {
        const SIZE: i32 = 16;
        let mut pixels = vec![0u8; (SIZE * SIZE * 4) as usize];
        for y in 0..SIZE {
            for x in 0..SIZE {
                let draw = match kind {
                    "play" => {
                        x >= 4
                            && x <= 12
                            && (y as f32 - 7.5).abs() <= ((12 - x) as f32 * 5.5) / 8.0
                    }
                    "pause" => y >= 3 && y <= 12 && ((4..=6).contains(&x) || (9..=11).contains(&x)),
                    "prev" => {
                        (y >= 3 && y <= 12 && (3..=4).contains(&x))
                            || (x >= 6
                                && x <= 13
                                && (y as f32 - 7.5).abs() <= ((x - 6) as f32 * 5.0) / 7.0)
                    }
                    "next" => {
                        (y >= 3 && y <= 12 && (11..=12).contains(&x))
                            || (x >= 2
                                && x <= 9
                                && (y as f32 - 7.5).abs() <= ((9 - x) as f32 * 5.0) / 7.0)
                    }
                    _ => false,
                };
                if draw {
                    let idx = ((y * SIZE + x) * 4) as usize;
                    pixels[idx] = 248; // B
                    pixels[idx + 1] = 245; // G
                    pixels[idx + 2] = 245; // R
                    pixels[idx + 3] = 255; // A
                }
            }
        }

        unsafe {
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: SIZE,
                    biHeight: -SIZE,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
            let Ok(hbm_color) =
                CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
            else {
                return HICON::default();
            };
            if !bits.is_null() {
                std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits as *mut u8, pixels.len());
            }
            let hbm_mask: HBITMAP = CreateBitmap(SIZE, SIZE, 1, 1, None);
            let ii = ICONINFO {
                fIcon: true.into(),
                xHotspot: 0,
                yHotspot: 0,
                hbmMask: hbm_mask,
                hbmColor: hbm_color,
            };
            let icon = CreateIconIndirect(&ii).unwrap_or_default();
            let _ = DeleteObject(hbm_color.into());
            let _ = DeleteObject(hbm_mask.into());
            icon
        }
    }

    unsafe extern "system" fn subclass_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_COMMAND {
            let code = ((wparam.0 >> 16) & 0xffff) as u32;
            let id = (wparam.0 & 0xffff) as u32;
            if code == THBN_CLICKED {
                if let Some(app) = APP_HANDLE.get() {
                    match id {
                        BTN_PREV => send_player_command(app, "prev"),
                        BTN_TOGGLE => send_player_command(app, "toggle"),
                        BTN_NEXT => send_player_command(app, "next"),
                        _ => {}
                    }
                }
            }
        }
        let orig = ORIG_WNDPROC.load(Ordering::Relaxed);
        if orig != 0 {
            let proc: WNDPROC = Some(std::mem::transmute::<
                isize,
                unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT,
            >(orig));
            CallWindowProcW(proc, hwnd, msg, wparam, lparam)
        } else {
            LRESULT(0)
        }
    }

    fn build_buttons(st: ThumbarSnapshot, is_playing: bool) -> [THUMBBUTTON; 3] {
        let mask: THUMBBUTTONMASK = THB_ICON | THB_TOOLTIP | THB_FLAGS;
        let flags = THUMBBUTTONFLAGS(0);
        [
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_PREV,
                iBitmap: 0,
                hIcon: HICON(st.icon_prev as *mut std::ffi::c_void),
                szTip: encode_tooltip("上一首"),
                dwFlags: flags,
            },
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_TOGGLE,
                iBitmap: 0,
                hIcon: HICON(
                    (if is_playing {
                        st.icon_pause
                    } else {
                        st.icon_play
                    }) as *mut std::ffi::c_void,
                ),
                szTip: encode_tooltip(if is_playing { "暂停" } else { "播放" }),
                dwFlags: flags,
            },
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_NEXT,
                iBitmap: 0,
                hIcon: HICON(st.icon_next as *mut std::ffi::c_void),
                szTip: encode_tooltip("下一首"),
                dwFlags: flags,
            },
        ]
    }

    pub fn setup_thumbar_buttons(app: &AppHandle, win: &WebviewWindow) {
        let _ = APP_HANDLE.set(app.clone());
        let Ok(hwnd) = win.hwnd() else {
            return;
        };
        let hwnd_win = HWND(hwnd.0);
        {
            let guard = STATE.lock().unwrap();
            if guard.is_some() {
                return;
            }
        }
        let mut st = ThumbarSnapshot {
            hwnd: hwnd.0 as isize,
            added: false,
            last_playing: None,
            icon_prev: make_icon("prev").0 as isize,
            icon_play: make_icon("play").0 as isize,
            icon_pause: make_icon("pause").0 as isize,
            icon_next: make_icon("next").0 as isize,
        };
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let orig = SetWindowLongPtrW(
                hwnd_win,
                GWLP_WNDPROC,
                subclass_wndproc as *const () as isize,
            );
            ORIG_WNDPROC.store(orig, Ordering::Release);
            if let Ok(taskbar) =
                CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
            {
                let _ = taskbar.HrInit();
                let buttons = build_buttons(st, false);
                if taskbar.ThumbBarAddButtons(hwnd_win, &buttons).is_ok() {
                    st.added = true;
                    st.last_playing = Some(false);
                }
            }
        }
        *STATE.lock().unwrap() = Some(st);
    }

    pub fn update_thumbar_buttons(app: &AppHandle, is_playing: bool) {
        let snapshot = {
            let mut guard = STATE.lock().unwrap();
            let Some(st) = guard.as_mut() else {
                return;
            };
            if st.added && st.last_playing == Some(is_playing) {
                return;
            }
            st.last_playing = Some(is_playing);
            *st
        };
        let _ = app.run_on_main_thread(move || {
            let hwnd = HWND(snapshot.hwnd as *mut std::ffi::c_void);
            unsafe {
                let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
                if let Ok(taskbar) =
                    CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
                {
                    let _ = taskbar.HrInit();
                    let buttons = build_buttons(snapshot, is_playing);
                    if !snapshot.added {
                        if taskbar.ThumbBarAddButtons(hwnd, &buttons).is_ok() {
                            if let Ok(mut guard) = STATE.lock() {
                                if let Some(st) = guard.as_mut() {
                                    st.added = true;
                                }
                            }
                        }
                    } else {
                        let _ = taskbar.ThumbBarUpdateButtons(hwnd, &buttons);
                    }
                }
            }
        });
    }
}

#[cfg(windows)]
pub use imp::{setup_thumbar_buttons, update_thumbar_buttons};

#[cfg(not(windows))]
pub fn setup_thumbar_buttons(_app: &tauri::AppHandle, _win: &tauri::WebviewWindow) {}

#[cfg(not(windows))]
pub fn update_thumbar_buttons(_app: &tauri::AppHandle, _is_playing: bool) {}
