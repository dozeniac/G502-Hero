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
