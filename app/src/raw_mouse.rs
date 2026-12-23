//! Counts how far the mouse moves, in the sensor's own steps ("counts"), before Windows applies
//! pointer speed or acceleration. The DPI finder uses it to measure a full turn in a game. It
//! sees the mouse while another window has focus, and only runs while something needs it.

/// Movement since the counter started: right and down are positive.
pub type Counts = (i64, i64);

pub use imp::{read, set_running};

#[cfg(windows)]
mod imp {
    use super::Counts;
    use std::ptr::null_mut;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicI64, Ordering};
    use std::sync::mpsc::{Sender, channel};
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::{
        GetRawInputData, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK, RIDEV_REMOVE,
        RIM_TYPEMOUSE, RegisterRawInputDevices,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, DispatchMessageW, GetMessageW, HWND_MESSAGE, MSG, PostThreadMessageW, WM_INPUT,
        WM_QUIT,
    };
    use windows_sys::w;

    const USAGE_PAGE_DESKTOP: u16 = 1;
    const USAGE_MOUSE: u16 = 2;
    /// Set in `usFlags` when the position is absolute (tablets, remote desktop), not a movement.
    const MOVE_ABSOLUTE: u16 = 1;

    static X: AtomicI64 = AtomicI64::new(0);
    static Y: AtomicI64 = AtomicI64::new(0);
    /// Id of the thread that is counting.
    static THREAD: Mutex<Option<u32>> = Mutex::new(None);

    pub fn set_running(on: bool) {
        let mut thread = THREAD.lock().unwrap();
        match (*thread, on) {
            (None, true) => {
                X.store(0, Ordering::SeqCst);
                Y.store(0, Ordering::SeqCst);
                let (tx, rx) = channel();
                std::thread::spawn(move || count(&tx));
                *thread = rx.recv().ok();
            }
            (Some(id), false) => {
                unsafe { PostThreadMessageW(id, WM_QUIT, 0, 0) };
                *thread = None;
            }
            _ => {}
        }
    }

    /// None while the counter is not running.
    pub fn read() -> Option<Counts> {
        THREAD.lock().unwrap().map(|_| (X.load(Ordering::SeqCst), Y.load(Ordering::SeqCst)))
    }

    fn register(flags: u32, target: HWND) -> bool {
        let device = RAWINPUTDEVICE { usUsagePage: USAGE_PAGE_DESKTOP, usUsage: USAGE_MOUSE, dwFlags: flags, hwndTarget: target };
        unsafe { RegisterRawInputDevices(&device, 1, size_of::<RAWINPUTDEVICE>() as u32) != 0 }
    }

    /// Runs until WM_QUIT. Sends its thread id once movements are being counted; if that fails,
    /// `ready` is dropped without an id.
    fn count(ready: &Sender<u32>) {
        unsafe {
            // Raw input needs a window to go to; a message-only one is never shown.
            let window =
                CreateWindowExW(0, w!("STATIC"), null_mut(), 0, 0, 0, 0, 0, HWND_MESSAGE, null_mut(), null_mut(), null_mut());
            if window.is_null() {
                return;
            }
            if register(RIDEV_INPUTSINK, window) && ready.send(GetCurrentThreadId()).is_ok() {
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                    if msg.message == WM_INPUT {
                        add(msg.lParam as HRAWINPUT);
                    }
                    DispatchMessageW(&msg);
                }
                register(RIDEV_REMOVE, null_mut());
            }
            DestroyWindow(window);
        }
    }

    unsafe fn add(handle: HRAWINPUT) {
        let mut input: RAWINPUT = unsafe { std::mem::zeroed() };
        let mut size = size_of::<RAWINPUT>() as u32;
        let header = size_of::<RAWINPUTHEADER>() as u32;
        let copied = unsafe { GetRawInputData(handle, RID_INPUT, (&raw mut input).cast(), &mut size, header) };
        if copied == u32::MAX || input.header.dwType != RIM_TYPEMOUSE {
            return;
        }
        let mouse = unsafe { input.data.mouse };
        if mouse.usFlags & MOVE_ABSOLUTE == 0 {
            X.fetch_add(i64::from(mouse.lLastX), Ordering::SeqCst);
            Y.fetch_add(i64::from(mouse.lLastY), Ordering::SeqCst);
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn set_running(_on: bool) {}

    pub fn read() -> Option<super::Counts> {
        None
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::thread::sleep;
    use std::time::Duration;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_MOUSE, MOUSEEVENTF_MOVE, SendInput};

    fn nudge(dx: i32, dy: i32) {
        unsafe {
            let mut input: INPUT = std::mem::zeroed();
            input.r#type = INPUT_MOUSE;
            input.Anonymous.mi.dx = dx;
            input.Anonymous.mi.dy = dy;
            input.Anonymous.mi.dwFlags = MOUSEEVENTF_MOVE;
            SendInput(1, &input, size_of::<INPUT>() as i32);
        }
    }

    #[test]
    #[ignore = "moves the pointer"]
    fn counts_without_focus_and_restarts_at_zero() {
        assert_eq!(read(), None);
        for _ in 0..2 {
            set_running(true);
            for _ in 0..100 {
                nudge(7, -3);
                sleep(Duration::from_millis(2));
            }
            sleep(Duration::from_millis(200));
            assert_eq!(read(), Some((700, -300)));
            set_running(false);
            assert_eq!(read(), None);
        }
    }
}
