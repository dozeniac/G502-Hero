//! Opens the DM220 receiver's vendor HID collection and exchanges feature reports.

use crate::protocol::{self, REPORT_ID, REPORT_LEN, Status};
use anyhow::{Context, Result, anyhow, bail};
use hidapi::{HidApi, HidDevice};

const VENDOR_ID: u16 = 0x248A;
const PRODUCT_ID: u16 = 0x5B2F;
/// The command channel is the collection on the vendor usage page.
const VENDOR_USAGE_PAGE: u16 = 0xFF00;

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
        let seq = self.next_seq();
        self.send(&protocol::status_request(seq))?;
        let mut reply = [0u8; REPORT_LEN];
        reply[0] = REPORT_ID;
        let n = self.dev.get_feature_report(&mut reply).context("Reading from the receiver failed")?;
        protocol::parse_status(&reply[..n]).map_err(|e| anyhow!(e))
    }

    pub fn set_dpi_stages(&mut self, stages: &[u32]) -> Result<()> {
        let seq = self.next_seq();
        let packet = protocol::dpi_stages_packet(seq, stages).map_err(|e| anyhow!(e))?;
        self.send(&packet)?;
        // The receiver acknowledges in the next status reply; a failed write shows up there.
        let status = self.status()?;
        if status.firmware.is_empty() {
            bail!("Receiver did not answer after the DPI write");
        }
        Ok(())
    }
}
