//! Profile colours. The tray icon, the popup and the settings window all use the same colour for
//! a profile: the palette slot saved with it, so it never changes when other profiles come and go.

/// Deltaco orange first (the DM220 logo colour), then colours that stay apart on dark and light.
const PROFILE_COLORS: [[u8; 3]; 8] = [
    [0xFF, 0x8A, 0x1F], // orange
    [0x2E, 0xC4, 0xF0], // cyan
    [0x8B, 0xD9, 0x3B], // lime
    [0xE0, 0x5C, 0xF5], // magenta
    [0xFF, 0xD1, 0x3B], // yellow
    [0x5B, 0x7C, 0xFF], // blue
    [0xFF, 0x5C, 0x7A], // pink
    [0x3B, 0xE0, 0xB0], // mint
];

/// Grey used while no profile from this app is active.
pub const NEUTRAL: [u8; 3] = [0xB4, 0xB4, 0xBE];

/// Number of colour slots a profile can be given.
pub const SLOTS: usize = PROFILE_COLORS.len();

pub fn profile_color(index: usize) -> [u8; 3] {
    PROFILE_COLORS[index % PROFILE_COLORS.len()]
}

pub fn hex([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}
