//! Shared core for the DM220 tools: the receiver protocol, HID access and saved profiles.
//! Used by the `dm220` CLI and the desktop app in `app/`.
//!
//! `device` and `protocol` are the DM220; `g502` and `hidpp` are the Logitech G502 HERO;
//! `mouse` picks whichever of the two is plugged in.

pub mod device;
pub mod g502;
pub mod hidpp;
pub mod mouse;
pub mod profiles;
pub mod protocol;
