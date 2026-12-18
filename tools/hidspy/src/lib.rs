//! Logging proxy for hid.dll: forwards to the real SysWOW64 hid.dll and logs feature reports.
use std::ffi::c_void;
use std::io::Write;
use std::sync::OnceLock;

type H = *mut c_void;
#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryA(n: *const u8) -> H;
    fn GetProcAddress(m: H, n: *const u8) -> *const c_void;
}
fn real() -> H {
    static M: OnceLock<usize> = OnceLock::new();
    *M.get_or_init(|| unsafe { LoadLibraryA(b"C:\\Windows\\SysWOW64\\hid.dll\0".as_ptr()) as usize }) as H
}
unsafe fn sym(n: &[u8]) -> *const c_void { GetProcAddress(real(), n.as_ptr()) }
fn log(s: String) {
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open("hidspy.log") {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
        let _ = writeln!(f, "{t} {s}");
    }
}
fn hex(p: *const u8, n: u32) -> String {
    let s = unsafe { std::slice::from_raw_parts(p, n as usize) };
    s.iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(" ")
}

#[no_mangle] pub unsafe extern "system" fn HidD_GetHidGuid(g: *mut c_void) {
    let f: extern "system" fn(*mut c_void) = std::mem::transmute(sym(b"HidD_GetHidGuid\0")); f(g)
}
#[no_mangle] pub unsafe extern "system" fn HidD_GetPreparsedData(h: H, p: *mut H) -> u8 {
    let f: extern "system" fn(H, *mut H) -> u8 = std::mem::transmute(sym(b"HidD_GetPreparsedData\0")); f(h, p)
}
#[no_mangle] pub unsafe extern "system" fn HidD_FreePreparsedData(p: H) -> u8 {
    let f: extern "system" fn(H) -> u8 = std::mem::transmute(sym(b"HidD_FreePreparsedData\0")); f(p)
}
#[no_mangle] pub unsafe extern "system" fn HidP_GetCaps(p: H, c: *mut c_void) -> i32 {
    let f: extern "system" fn(H, *mut c_void) -> i32 = std::mem::transmute(sym(b"HidP_GetCaps\0")); f(p, c)
}
#[no_mangle] pub unsafe extern "system" fn HidD_GetAttributes(h: H, a: *mut u16) -> u8 {
    let f: extern "system" fn(H, *mut u16) -> u8 = std::mem::transmute(sym(b"HidD_GetAttributes\0"));
    let r = f(h, a);
    if r != 0 { log(format!("ATTR h={h:?} vid={:04x} pid={:04x}", *a.add(2), *a.add(3))); }
    r
}
#[no_mangle] pub unsafe extern "system" fn HidD_SetFeature(h: H, b: *mut u8, n: u32) -> u8 {
    let f: extern "system" fn(H, *mut u8, u32) -> u8 = std::mem::transmute(sym(b"HidD_SetFeature\0"));
    let r = f(h, b, n);
    log(format!("SET h={h:?} ok={r} [{}]", hex(b, n))); r
}
#[no_mangle] pub unsafe extern "system" fn HidD_GetFeature(h: H, b: *mut u8, n: u32) -> u8 {
    let f: extern "system" fn(H, *mut u8, u32) -> u8 = std::mem::transmute(sym(b"HidD_GetFeature\0"));
    log(format!("GETREQ h={h:?} [{}]", hex(b, n.min(4))));
    let r = f(h, b, n);
    log(format!("GET h={h:?} ok={r} [{}]", hex(b, n))); r
}

// ---------- kernel32 hooks (patched into the exe's import table) ----------
// Logs which HID collection each handle is (CreateFileW) and any WriteFile / ReadFile on those
// handles: output and input reports do not go through hid.dll.

use std::sync::Mutex;

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleA(n: *const u8) -> H;
    fn VirtualProtect(a: *mut c_void, s: usize, p: u32, old: *mut u32) -> i32;
}

static HID_HANDLES: Mutex<Vec<usize>> = Mutex::new(Vec::new());
static REAL: OnceLock<[usize; 3]> = OnceLock::new();

fn is_hid(h: H) -> bool {
    HID_HANDLES.lock().map(|v| v.contains(&(h as usize))).unwrap_or(false)
}

unsafe extern "system" fn hook_create_file_w(p: *const u16, a: u32, s: u32, sa: H, c: u32, f: u32, t: H) -> H {
    let real: extern "system" fn(*const u16, u32, u32, H, u32, u32, H) -> H = std::mem::transmute(REAL.get().unwrap()[0]);
    let h = real(p, a, s, sa, c, f, t);
    if !p.is_null() {
        let mut n = 0;
        while *p.add(n) != 0 { n += 1; }
        let path = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
        if path.to_lowercase().contains("vid_248a") {
            log(format!("OPEN h={h:?} access={a:x} flags={f:x} path={path}"));
            if let Ok(mut v) = HID_HANDLES.lock() { v.push(h as usize); }
        }
    }
    h
}

unsafe extern "system" fn hook_write_file(h: H, b: *const u8, n: u32, w: *mut u32, o: H) -> i32 {
    let real: extern "system" fn(H, *const u8, u32, *mut u32, H) -> i32 = std::mem::transmute(REAL.get().unwrap()[1]);
    let r = real(h, b, n, w, o);
    if is_hid(h) { log(format!("WRITE h={h:?} ok={r} [{}]", hex(b, n.min(80)))); }
    r
}

unsafe extern "system" fn hook_read_file(h: H, b: *mut u8, n: u32, rd: *mut u32, o: H) -> i32 {
    let real: extern "system" fn(H, *mut u8, u32, *mut u32, H) -> i32 = std::mem::transmute(REAL.get().unwrap()[2]);
    let r = real(h, b, n, rd, o);
    if is_hid(h) {
        let got = if rd.is_null() { n } else { *rd };
        log(format!("READ h={h:?} ok={r} [{}]", hex(b, got.min(80))));
    }
    r
}

/// Replaces kernel32 CreateFileW / WriteFile / ReadFile in the exe's import address table.
unsafe fn patch_imports() {
    let k32 = GetModuleHandleA(b"kernel32.dll\0".as_ptr());
    let targets = [
        GetProcAddress(k32, b"CreateFileW\0".as_ptr()) as usize,
        GetProcAddress(k32, b"WriteFile\0".as_ptr()) as usize,
        GetProcAddress(k32, b"ReadFile\0".as_ptr()) as usize,
    ];
    let _ = REAL.set(targets);
    let hooks = [hook_create_file_w as usize, hook_write_file as usize, hook_read_file as usize];

    let base = GetModuleHandleA(std::ptr::null()) as *const u8;
    let rd = |off: usize| std::ptr::read_unaligned(base.add(off) as *const u32) as usize;
    let nt = rd(0x3C);
    // PE32: optional header at nt+24, data directory at +96, import table is entry 1.
    let imports = rd(nt + 24 + 96 + 8);
    let mut desc = imports;
    let mut patched = 0;
    loop {
        let name = rd(desc + 12);
        if name == 0 { break; }
        let mut thunk = rd(desc + 16);
        loop {
            let slot = base.add(thunk) as *mut usize;
            let addr = *slot;
            if addr == 0 { break; }
            if let Some(i) = targets.iter().position(|&t| t == addr) {
                let mut old = 0u32;
                VirtualProtect(slot as *mut c_void, 4, 0x04, &mut old);
                *slot = hooks[i];
                VirtualProtect(slot as *mut c_void, 4, old, &mut old);
                patched += 1;
            }
            thunk += 4;
        }
        desc += 20;
    }
    log(format!("HOOKS patched={patched}"));
}

#[no_mangle]
pub unsafe extern "system" fn DllMain(_inst: H, reason: u32, _r: H) -> i32 {
    const PROCESS_ATTACH: u32 = 1;
    if reason == PROCESS_ATTACH {
        patch_imports();
    }
    1
}
