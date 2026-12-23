//! Checks that a Logitech G502 HERO can be read and controlled.
//!
//! cargo run --example g502            read settings, change nothing
//! cargo run --example g502 test       change the DPI for a moment and put it back
//! cargo run --example g502 watch      print what the mouse reports for 20 s; press its buttons
use anyhow::{Result, bail};
use dm220::g502::{G502, Mode, PRODUCT_ID, VENDOR_ID, parse_onboard_dpi};
use std::thread::sleep;
use std::time::{Duration, Instant};

const TEST_DPIS: [u16; 2] = [400, 3200];
const TEST_HOLD: Duration = Duration::from_millis(1500);
const WATCH_TIME: Duration = Duration::from_secs(20);

fn main() -> Result<()> {
    match std::env::args().nth(1).as_deref() {
        None => info(),
        Some("test") => test(),
        Some("watch") => watch(),
        Some(other) => bail!("Unknown command '{other}'. Use test, watch or nothing."),
    }
}

fn info() -> Result<()> {
    println!("USB collections:");
    let api = hidapi::HidApi::new()?;
    for d in api.device_list().filter(|d| d.vendor_id() == VENDOR_ID && d.product_id() == PRODUCT_ID) {
        println!("  interface {} usage {:04x}:{:04x}", d.interface_number(), d.usage_page(), d.usage());
    }
    let mouse = G502::open()?;
    println!("DPI range:  {:?}", mouse.dpi_range()?);
    println!("DPI now:    {}", mouse.dpi()?);
    println!("Mode:       {:?}", mouse.mode()?);
    println!("Stage:      {:?}", mouse.current_stage());
    let memory = mouse.memory_info()?;
    println!("Memory:     {memory:?}");
    let sector = mouse.current_profile_sector()?;
    println!("Profile:    sector {sector:#06x}");
    if sector != 0 {
        println!("Stored DPI: {:?}", parse_onboard_dpi(&mouse.read_sector(sector, memory.sector_size)?));
    }
    Ok(())
}

/// Tries DPI changes in the mouse's current mode, then in the other one.
fn test() -> Result<()> {
    let mouse = G502::open()?;
    let (mode, dpi) = (mouse.mode()?, mouse.dpi()?);
    println!("Before: {dpi} DPI, {mode:?} mode");
    let other = if mode == Mode::Onboard { Mode::Host } else { Mode::Onboard };
    let current_mode = try_dpis(&mouse);
    let other_mode = mouse.set_mode(other).and_then(|()| try_dpis(&mouse));
    // Put everything back whatever happened above.
    let mode_back = mouse.set_mode(mode);
    let dpi_back = mouse.set_dpi(dpi);
    println!("{mode:?} mode: {}", outcome(&current_mode));
    println!("{other:?} mode: {}", outcome(&other_mode));
    let (mode_now, dpi_now) = (mouse.mode()?, mouse.dpi()?);
    println!("After:  {dpi_now} DPI, {mode_now:?} mode");
    if (mode_now, dpi_now) != (mode, dpi) {
        bail!("Not restored ({mode_back:?}, {dpi_back:?}). Unplug the mouse and plug it back in.");
    }
    Ok(())
}

fn try_dpis(mouse: &G502) -> Result<()> {
    for dpi in TEST_DPIS {
        mouse.set_dpi(dpi)?;
        let now = mouse.dpi()?;
        println!("  asked for {dpi}, mouse says {now}");
        if now != dpi {
            bail!("the mouse stayed at {now} DPI");
        }
        sleep(TEST_HOLD);
    }
    Ok(())
}

fn outcome(result: &Result<()>) -> String {
    match result {
        Ok(()) => "DPI changes work".into(),
        Err(e) => format!("failed, {e:#}"),
    }
}

fn watch() -> Result<()> {
    let mouse = G502::open()?;
    println!("Mode {:?}. Press the DPI buttons.", mouse.mode()?);
    let start = Instant::now();
    while start.elapsed() < WATCH_TIME {
        if let Some(report) = mouse.next_event(Duration::from_millis(500))? {
            let hex: Vec<String> = report.iter().map(|b| format!("{b:02x}")).collect();
            println!("{:>5.1}s  {}  now {} DPI", start.elapsed().as_secs_f32(), hex.join(" "), mouse.dpi()?);
        }
    }
    Ok(())
}
