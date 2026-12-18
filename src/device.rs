//! Opens the DM220 receiver's vendor HID collection and exchanges feature reports.

use crate::protocol::{self, REPORT_ID, REPORT_LEN, Status};
use anyhow::{Context, Result, anyhow};
use hidapi::{HidApi, HidDevice};
use std::thread::sleep;
use std::time::Duration;

const VENDOR_ID: u16 = 0x248A;
const PRODUCT_ID: u16 = 0x5B2F;
/// The command channel is the collection on the vendor usage page.
const VENDOR_USAGE_PAGE: u16 = 0xFF00;
/// The official app waits ~10 ms between a request and reading its reply.
const REPLY_DELAY: Duration = Duration::from_millis(10);
/// The receiver answers "device not functioning" while it relays a write to the mouse,
/// or while the mouse wakes up. A few short retries ride that out.
const READ_ATTEMPTS: u32 = 4;
const RETRY_DELAY: Duration = Duration::from_millis(60);

pub struct Receiver {
    dev: HidDevice,
    seq: u8,
}

impl Receiver {
    pub fn open() -> Result<Self> {
        let api = HidApi::new().context("HID init failed")?;
        let info = api
            .device_list()
            .find(|d| {
                d.vendor_id() == VENDOR_ID
                    && d.product_id() == PRODUCT_ID
                    && d.usage_page() == VENDOR_USAGE_PAGE
            })
            .ok_or_else(|| anyhow!("DM220 receiver (USB 248A:5B2F) not found. Is the dongle plugged in?"))?;
        let dev = info.open_device(&api).context("Could not open the DM220 receiver")?;
        Ok(Self { dev, seq: 0 })
    }

    fn next_seq(&mut self) -> u8 {
        self.seq = self.seq.wrapping_add(1);
        self.seq
    }

    fn send(&self, packet: &[u8; REPORT_LEN]) -> Result<()> {
        self.dev.send_feature_report(packet).context("Sending to the receiver failed")
    }

    pub fn status(&mut self) -> Result<Status> {
        let mut last_error = None;
        for attempt in 0..READ_ATTEMPTS {
            if attempt > 0 {
                sleep(RETRY_DELAY);
            }
            match self.try_status() {
                Ok(status) => return Ok(status),
                Err(e) => last_error = Some(e),
            }
        }
        Err(last_error.unwrap_or_else(|| anyhow!("No reply from the receiver")))
    }

    /// The whole status reply, for debugging unknown fields.
    pub fn raw_status(&mut self) -> Result<Vec<u8>> {
        let seq = self.next_seq();
        self.send(&protocol::status_request(seq))?;
        sleep(REPLY_DELAY);
        let mut reply = [0u8; REPORT_LEN];
        reply[0] = REPORT_ID;
        let n = self.dev.get_feature_report(&mut reply).context("Reading from the receiver failed")?;
        Ok(reply[..n].to_vec())
    }

    fn try_status(&mut self) -> Result<Status> {
        let seq = self.next_seq();
        self.send(&protocol::status_request(seq))?;
        sleep(REPLY_DELAY);
        let mut reply = [0u8; REPORT_LEN];
        reply[0] = REPORT_ID;
        let n = self.dev.get_feature_report(&mut reply).context("Reading from the receiver failed")?;
        protocol::parse_status(&reply[..n]).map_err(|e| anyhow!(e))
    }

    /// Writes the stage table. The protocol has no reply for this; a write the receiver refuses
    /// fails here, anything else is in flight to the mouse.
    pub fn set_dpi_stages(&mut self, stages: &[u32]) -> Result<()> {
        let seq = self.next_seq();
        let packet = protocol::dpi_stages_packet(seq, stages).map_err(|e| anyhow!(e))?;
        self.send(&packet)
    }
}
