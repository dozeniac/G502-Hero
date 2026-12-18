//! Shared core for the DM220 tools: the receiver protocol, HID access and saved profiles.
//! Used by the `dm220` CLI and the desktop app in `app/`.

pub mod device;
pub mod profiles;
pub mod protocol;
