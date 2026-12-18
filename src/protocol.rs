//! Wire format of the DM220 wireless receiver (USB 248A:5B2F), reverse engineered by logging
//! the official Deltaco app's `HidD_SetFeature` / `HidD_GetFeature` calls.
//!
//! Every command is one 33-byte feature report on the vendor collection (usage page 0xFF00):
//!
//! ```text
//! [0] report id 0x0C
//! [1] 0x01 (constant)
//! [2] command
//! [3] 0x00 (status in replies)
//! [4] sequence number, incremented per command
//! [5..] payload
//! ```

/// Feature report ID of the vendor collection.
pub const REPORT_ID: u8 = 0x0C;
/// Report ID byte plus 32 data bytes.
pub const REPORT_LEN: usize = 33;
/// Number of DPI stages the DM220 cycles through with its DPI button.
pub const STAGE_COUNT: usize = 5;

const HEADER_CONST: u8 = 0x01;
/// Ask the receiver for its status (firmware id, battery). Reply is read with a GetFeature.
const CMD_STATUS: u8 = 0x20;
/// Write the DPI stage table.
const CMD_DPI_STAGES: u8 = 0x05;
/// Fixed bytes ahead of the DPI block: 0x01, then the block length (18 bytes).
const DPI_PAYLOAD_PREFIX: [u8; 2] = [0x01, 0x12];

/// Index of the battery percentage in a status reply (65 % read as 0x41 while the app showed 65 %).
const STATUS_BATTERY: usize = 18;
/// Current stage << 4 | stage count in a status reply (0x35 = stage 3 of 5).
const STATUS_STAGE: usize = 16;
/// ASCII firmware/chip id in a status reply ("M8382").
const STATUS_FIRMWARE: std::ops::Range<usize> = 8..13;

/// Lowest and highest DPI the sensor accepts, and its step.
pub const DPI_MIN: u32 = 200;
pub const DPI_MAX: u32 = 4800;
pub const DPI_STEP: u32 = 100;
/// The sensor table has a hole: after 2400 the next step is 3000 (2500-2900 do not exist).
const LOW_RANGE_MAX: u32 = 2400;
const HIGH_RANGE_MIN: u32 = 3000;
/// Code offsets: code = dpi/100 - 1 up to 2400, code = dpi/100 - 6 from 3000.
const LOW_RANGE_OFFSET: u32 = 1;
const HIGH_RANGE_OFFSET: u32 = 6;

/// Converts a DPI value into the sensor code the receiver expects.
pub fn dpi_to_code(dpi: u32) -> Result<u8, String> {
    if !is_valid_dpi(dpi) {
        return Err(format!("{dpi} DPI is not possible. {}", valid_dpi_hint(dpi)));
    }
    let steps = dpi / DPI_STEP;
    let offset = if dpi <= LOW_RANGE_MAX { LOW_RANGE_OFFSET } else { HIGH_RANGE_OFFSET };
    Ok((steps - offset) as u8)
}

/// Converts a sensor code back to DPI. Only the tests need it: the mouse never reports its stages.
#[cfg(test)]
pub fn code_to_dpi(code: u8) -> u32 {
    let low_max_code = LOW_RANGE_MAX / DPI_STEP - LOW_RANGE_OFFSET;
    let offset = if u32::from(code) <= low_max_code { LOW_RANGE_OFFSET } else { HIGH_RANGE_OFFSET };
    (u32::from(code) + offset) * DPI_STEP
}

pub fn is_valid_dpi(dpi: u32) -> bool {
    (DPI_MIN..=DPI_MAX).contains(&dpi)
        && dpi.is_multiple_of(DPI_STEP)
        && !(LOW_RANGE_MAX < dpi && dpi < HIGH_RANGE_MIN)
}

/// Every DPI value the mouse supports, lowest first.
pub fn all_valid_dpis() -> impl Iterator<Item = u32> {
    (DPI_MIN..=DPI_MAX).step_by(DPI_STEP as usize).filter(|d| is_valid_dpi(*d))
}

fn valid_dpi_hint(dpi: u32) -> String {
    let nearest = all_valid_dpis().min_by_key(|d| d.abs_diff(dpi)).unwrap_or(DPI_MIN);
    format!(
        "Use {DPI_MIN}-{LOW_RANGE_MAX} or {HIGH_RANGE_MIN}-{DPI_MAX} in steps of {DPI_STEP}. Nearest: {nearest}."
    )
}

fn header(command: u8, seq: u8) -> [u8; REPORT_LEN] {
    let mut r = [0u8; REPORT_LEN];
    r[0] = REPORT_ID;
    r[1] = HEADER_CONST;
    r[2] = command;
    r[4] = seq;
    r
}

pub fn status_request(seq: u8) -> [u8; REPORT_LEN] {
    header(CMD_STATUS, seq)
}

/// Builds the DPI table packet. `stages` holds 1 to 5 DPI values; stages beyond its length are
/// switched off in the enable mask (the DPI button then skips them) and filled with the last value.
/// DPI block: `<current stage << 4 | stage count> <enable mask> <5 x u16 LE stage codes>`.
/// `current` is the 1-based stage the mouse should switch to. The mouse loads a stage's DPI only
/// when its current stage changes, so a new table takes effect only if `current` differs from the
/// stage it is on (see `Receiver::set_dpi_stages`). The status reply reports the same
/// stage/count byte (byte 16), and the official app's profile calls it CurrentDPILevelValue.
pub fn dpi_stages_packet(seq: u8, stages: &[u32], current: usize) -> Result<[u8; REPORT_LEN], String> {
    if stages.is_empty() || stages.len() > STAGE_COUNT {
        return Err(format!("Give 1 to {STAGE_COUNT} DPI values, got {}.", stages.len()));
    }
    if current == 0 || current > stages.len() {
        return Err(format!("Stage {current} does not exist in a {}-stage table.", stages.len()));
    }
    let mut r = header(CMD_DPI_STAGES, seq);
    let prefix_at = 5;
    r[prefix_at..prefix_at + DPI_PAYLOAD_PREFIX.len()].copy_from_slice(&DPI_PAYLOAD_PREFIX);
    let level_at = prefix_at + DPI_PAYLOAD_PREFIX.len();
    r[level_at] = ((current as u8) << 4) | stages.len() as u8;
    let mask_at = level_at + 1;
    r[mask_at] = (1u8 << stages.len()) - 1;
    let last = *stages.last().unwrap();
    for i in 0..STAGE_COUNT {
        let dpi = stages.get(i).copied().unwrap_or(last);
        // Each stage is a 16-bit little-endian code. The app always leaves the high byte at 0.
        r[mask_at + 1 + i * 2] = dpi_to_code(dpi)?;
    }
    Ok(r)
}

/// Input report the receiver sends on its Col03 collection when the mouse changes DPI stage
/// (the DPI button): `05 06 01 01 <stage 1-5> ...`.
const STAGE_REPORT: [u8; 4] = [0x05, 0x06, 0x01, 0x01];

/// The 1-based stage from a stage-change input report, or None for any other report.
pub fn parse_stage_report(report: &[u8]) -> Option<u8> {
    let stage = *report.get(STAGE_REPORT.len())?;
    (report.starts_with(&STAGE_REPORT) && (1..=STAGE_COUNT as u8).contains(&stage)).then_some(stage)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Status {
    pub firmware: String,
    pub battery_percent: u8,
    /// Stage the mouse last reported (1-based), from DPI-button presses. The receiver does not
    /// update it for stage changes we write, so prefer a stage tracked since then.
    pub stage: Option<u8>,
}

pub fn parse_status(reply: &[u8]) -> Result<Status, String> {
    if reply.len() < REPORT_LEN || reply[0] != REPORT_ID || reply[2] != CMD_STATUS {
        return Err(format!("Unexpected status reply: {reply:02x?}"));
    }
    Ok(Status {
        firmware: String::from_utf8_lossy(&reply[STATUS_FIRMWARE]).into_owned(),
        battery_percent: reply[STATUS_BATTERY],
        stage: Some(reply[STATUS_STAGE] >> 4).filter(|s| (1..=STAGE_COUNT as u8).contains(s)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        s.split_whitespace().map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }

    #[test]
    fn codes_match_values_read_from_official_app() {
        // DPI shown by the official app next to the code it sent.
        let seen = [
            (200, 1), (400, 3), (500, 4), (700, 6), (800, 7), (1400, 13), (2000, 19), (2100, 20),
            (2400, 23), (3000, 24), (3300, 27), (4500, 39), (4800, 42),
        ];
        for (dpi, code) in seen {
            assert_eq!(dpi_to_code(dpi), Ok(code), "{dpi}");
            assert_eq!(code_to_dpi(code), dpi, "{code}");
        }
    }

    #[test]
    fn rejects_dpis_the_sensor_lacks() {
        for dpi in [100, 150, 2500, 2900, 4900, 250] {
            assert!(dpi_to_code(dpi).is_err(), "{dpi}");
        }
        assert_eq!(all_valid_dpis().count(), 42);
    }

    #[test]
    fn packet_matches_captured_bytes() {
        let captured = hex(
            "0c 01 05 00 0a 01 12 35 1f 06 00 03 00 04 00 06 00 2a 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00",
        );
        // The official app sent this while the mouse was on stage 3 of 5 (0x35).
        let built = dpi_stages_packet(0x0a, &[700, 400, 500, 700, 4800], 3).unwrap();
        assert_eq!(built.to_vec(), captured);
    }

    #[test]
    fn fewer_stages_clear_mask_bits() {
        let p = dpi_stages_packet(1, &[400, 800], 1).unwrap();
        assert_eq!(p[7], 0x12);
        assert_eq!(p[8], 0b11);
        assert_eq!(&p[9..19], &[3, 0, 7, 0, 7, 0, 7, 0, 7, 0]);
    }

    #[test]
    fn stage_reports_parse() {
        // Captured while pressing the DPI button: stage 4, then stage 1.
        assert_eq!(parse_stage_report(&hex("05 06 01 01 04 00 00 00 4a de 30 ff 8a 05 20")), Some(4));
        assert_eq!(parse_stage_report(&hex("05 06 01 01 01 2a 00 00 4a de 30 ff 8a 05 20")), Some(1));
        assert_eq!(parse_stage_report(&hex("05 06 01 01 09")), None);
        assert_eq!(parse_stage_report(&hex("05 07 01 01 02")), None);
    }

    #[test]
    fn status_reply_parses() {
        let reply = hex(
            "0c 01 20 00 01 01 10 00 4d 38 33 38 32 01 11 12 25 01 41 00 ff 01 00 4a de 30 ff ff 00 01 8a 05 20",
        );
        let s = parse_status(&reply).unwrap();
        assert_eq!(s.firmware, "M8382");
        assert_eq!(s.battery_percent, 65);
        assert_eq!(s.stage, Some(2));
    }
}
