//! Message format of Logitech's HID++ 2.0 protocol, as far as DPI control needs it.
//!
//! Every message is one 20-byte "long" report on the vendor collection:
//!
//! ```text
//! [0] report id 0x11
//! [1] device index (0xFF = the wired mouse itself)
//! [2] feature index (looked up at run time with the root feature)
//! [3] function << 4 | software id
//! [4..20] parameters
//! ```
//!
//! The mouse answers with the same bytes 1-3. Errors have 0xFF as the feature index, followed by
//! bytes 2 and 3 of the request and an error code. Events the mouse sends on its own have
//! software id 0.

pub const REPORT_ID: u8 = 0x11;
pub const REPORT_LEN: usize = 20;
pub const PARAM_COUNT: usize = 16;
/// Device index of a mouse on a cable (receivers number their devices 1-6).
const DEVICE_WIRED: u8 = 0xFF;
/// Marks replies to this program; other HID++ software uses other ids, events use 0.
const SOFTWARE_ID: u8 = 0x0A;
const ERROR_FEATURE_INDEX: u8 = 0xFF;

/// A DPI list entry above this is a step size, not a DPI.
const DPI_STEP_MARKER: u16 = 0xE000;

pub type Params = [u8; PARAM_COUNT];

#[derive(Debug, PartialEq, Eq)]
pub enum Reply {
    /// The answer to the request.
    Answer(Params),
    /// The mouse refused the request.
    Error(u8),
    /// Something else (an event, a reply to other software).
    Unrelated,
}

/// Builds a request. `params` holds up to 16 bytes, the rest is zero.
pub fn request(feature_index: u8, function: u8, params: &[u8]) -> [u8; REPORT_LEN] {
    let mut r = [0u8; REPORT_LEN];
    r[0] = REPORT_ID;
    r[1] = DEVICE_WIRED;
    r[2] = feature_index;
    r[3] = function << 4 | SOFTWARE_ID;
    r[4..4 + params.len()].copy_from_slice(params);
    r
}

/// Sorts an incoming report: is it the answer to `request`?
pub fn parse_reply(request: &[u8; REPORT_LEN], report: &[u8]) -> Reply {
    if report.len() < REPORT_LEN || report[0] != REPORT_ID || report[1] != request[1] {
        return Reply::Unrelated;
    }
    if report[2] == ERROR_FEATURE_INDEX && report[3..5] == request[2..4] {
        return Reply::Error(report[5]);
    }
    if report[2..4] != request[2..4] {
        return Reply::Unrelated;
    }
    let mut params = [0u8; PARAM_COUNT];
    params.copy_from_slice(&report[4..REPORT_LEN]);
    Reply::Answer(params)
}

/// Splits a report the mouse sent on its own into feature index, event number and parameters.
/// None for replies, which carry a software id.
pub fn parse_event(report: &[u8]) -> Option<(u8, u8, Params)> {
    if report.len() < REPORT_LEN || report[0] != REPORT_ID || report[1] != DEVICE_WIRED || report[3] & 0x0F != 0 {
        return None;
    }
    let mut params = [0u8; PARAM_COUNT];
    params.copy_from_slice(&report[4..REPORT_LEN]);
    Some((report[2], report[3] >> 4, params))
}

pub fn error_text(code: u8) -> &'static str {
    match code {
        1 => "unknown error",
        2 => "invalid argument",
        3 => "out of range",
        4 => "hardware error",
        5 => "Logitech internal error",
        6 => "invalid feature index",
        7 => "invalid function",
        8 => "busy",
        9 => "unsupported",
        _ => "undocumented error",
    }
}

pub fn be16(bytes: &[u8]) -> u16 {
    u16::from_be_bytes([bytes[0], bytes[1]])
}

/// The DPI values a sensor accepts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DpiRange {
    pub min: u16,
    pub max: u16,
    /// 0 when the sensor reports a plain list instead of a range.
    pub step: u16,
}

/// Reads a sensor DPI list: big-endian values up to a zero, where a value above 0xE000 is the
/// step between its neighbours (100, 0xE032, 16000 = 100 to 16000 in steps of 50).
pub fn parse_dpi_list(list: &[u8]) -> Option<DpiRange> {
    let mut step = 0;
    let mut values = Vec::new();
    for value in list.chunks_exact(2).map(be16).take_while(|v| *v != 0) {
        if value > DPI_STEP_MARKER {
            step = value - DPI_STEP_MARKER;
        } else {
            values.push(value);
        }
    }
    Some(DpiRange { min: *values.iter().min()?, max: *values.iter().max()?, step })
}

/// CRC-16/CCITT-FALSE, which closes every sector of the mouse's profile memory.
pub fn crc(data: &[u8]) -> u16 {
    data.iter().fold(0xFFFF, |crc, byte| {
        (0..8).fold(crc ^ (u16::from(*byte) << 8), |c, _| if c & 0x8000 != 0 { c << 1 ^ 0x1021 } else { c << 1 })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_and_replies_match_up() {
        let req = request(0x07, 3, &[0, 0x03, 0x20]);
        assert_eq!(req[..7], [0x11, 0xFF, 0x07, 0x3A, 0x00, 0x03, 0x20]);
        assert!(matches!(parse_reply(&req, &req), Reply::Answer(p) if p[..3] == [0, 0x03, 0x20]));

        let mut error = [0u8; REPORT_LEN];
        error[..6].copy_from_slice(&[0x11, 0xFF, 0xFF, 0x07, 0x3A, 0x02]);
        assert_eq!(parse_reply(&req, &error), Reply::Error(2));

        // An event from the same feature has software id 0.
        let mut event = req;
        event[3] = 0x30;
        assert_eq!(parse_reply(&req, &event), Reply::Unrelated);
        assert!(matches!(parse_event(&event), Some((0x07, 3, p)) if p[..3] == [0, 0x03, 0x20]));
        assert_eq!(parse_event(&req), None);
        assert_eq!(parse_reply(&req, &req[..7]), Reply::Unrelated);
    }

    #[test]
    fn dpi_lists() {
        let range = [0x00, 0x64, 0xE0, 0x32, 0x3E, 0x80, 0, 0];
        assert_eq!(parse_dpi_list(&range), Some(DpiRange { min: 100, max: 16000, step: 50 }));
        let plain = [0x01, 0x90, 0x03, 0x20, 0, 0];
        assert_eq!(parse_dpi_list(&plain), Some(DpiRange { min: 400, max: 800, step: 0 }));
        assert_eq!(parse_dpi_list(&[0, 0]), None);
    }

    #[test]
    fn crc_check_value() {
        assert_eq!(crc(b"123456789"), 0x29B1);
    }
}
