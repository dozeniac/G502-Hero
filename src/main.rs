//! dm220: set DPI stages and switch sensitivity profiles on a Deltaco Gaming DM220 mouse,
//! without Deltaco's own software.

use anyhow::{Result, anyhow};
use clap::{Parser, Subcommand};
use dm220::device::Receiver;
use dm220::profiles::{Aim, Profile, Store};
use dm220::protocol;

#[derive(Parser)]
#[command(version, about = "DPI profiles for the Deltaco Gaming DM220 mouse")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Show receiver firmware, battery and the active profile.
    Status,
    /// List saved profiles.
    List,
    /// Write a saved profile to the mouse.
    Apply { name: String },
    /// Write the next saved profile (alphabetical, wraps around). Handy on a hotkey.
    Next,
    /// Save a profile: 1 to 5 DPI values, in DPI-button order. Fewer than 5 disables the rest.
    Save {
        name: String,
        #[arg(required = true, num_args = 1..=protocol::STAGE_COUNT)]
        dpi: Vec<u32>,
        /// Also write it to the mouse right away.
        #[arg(long)]
        apply: bool,
    },
    /// Set a profile's hold-to-aim DPI (the tray app switches to it while the button is held),
    /// or `off` to remove it.
    Aim {
        name: String,
        /// DPI while held, or `off`.
        dpi: String,
        /// Button to hold: right, back or forward.
        #[arg(default_value = "right")]
        button: String,
    },
    /// Delete a saved profile.
    Delete { name: String },
    /// Write DPI stages directly without saving a profile.
    Set {
        #[arg(required = true, num_args = 1..=protocol::STAGE_COUNT)]
        dpi: Vec<u32>,
    },
    /// Print every DPI value the sensor supports.
    Dpis,
}

fn main() {
    if let Err(e) = run(Cli::parse()) {
        eprintln!("error: {e:#}");
        std::process::exit(1);
    }
}

fn run(cli: Cli) -> Result<()> {
    match cli.command {
        Command::Status => {
            let status = Receiver::open()?.status()?;
            let store = Store::load()?;
            println!("Receiver firmware: {}", status.firmware);
            println!("Battery:           {}%", status.battery_percent);
            match &store.active {
                Some(name) => println!("Active profile:    {name} {}", stages_text(&store.get(name)?.stages)),
                None => println!("Active profile:    none set by this tool yet"),
            }
        }
        Command::List => {
            let store = Store::load()?;
            for name in store.names_sorted() {
                let profile = &store.profiles[&name];
                let marker = if store.active.as_deref() == Some(name.as_str()) { "*" } else { " " };
                let key = profile.hotkey.as_deref().unwrap_or("");
                let aim = profile.aim.map(|a| format!("  aim {} ({:?})", a.dpi, a.button)).unwrap_or_default();
                println!("{marker} {name:<16} {:<40} {key}{aim}", stages_text(&profile.stages));
            }
            println!("\nSaved in {}", Store::path()?.display());
        }
        Command::Apply { name } => {
            let mut store = Store::load()?;
            apply(&mut store, &name)?;
        }
        Command::Next => {
            let mut store = Store::load()?;
            let next = store.next_name().ok_or_else(|| anyhow!("No profiles saved yet. Use `dm220 save`."))?;
            apply(&mut store, &next)?;
        }
        Command::Save { name, dpi, apply: write_now } => {
            let mut store = Store::load()?;
            // Re-saving an existing profile keeps its hotkey and colour.
            let exists = store.profiles.contains_key(&name);
            let old = store.profiles.get(&name);
            let (hotkey, aim) = (old.and_then(|p| p.hotkey.clone()), old.and_then(|p| p.aim));
            store.upsert(exists.then_some(name.as_str()), &name, Profile { hotkey, aim, ..Profile::new(dpi) })?;
            store.fill_missing_hotkeys();
            store.save()?;
            println!("Saved '{name}'.");
            if write_now {
                apply(&mut store, &name)?;
            }
        }
        Command::Aim { name, dpi, button } => {
            let mut store = Store::load()?;
            let mut profile = store.get(&name)?.clone();
            profile.aim = if dpi.eq_ignore_ascii_case("off") {
                None
            } else {
                let dpi = dpi.parse().map_err(|_| anyhow!("Give a DPI value or `off`, not '{dpi}'."))?;
                Some(Aim { dpi, button: button.parse().map_err(anyhow::Error::msg)? })
            };
            store.upsert(Some(&name), &name, profile.clone())?;
            store.save()?;
            match profile.aim {
                Some(a) => println!("'{name}': hold {:?} for {} DPI (the tray app does the switching).", a.button, a.dpi),
                None => println!("'{name}': aim DPI off."),
            }
        }
        Command::Delete { name } => {
            let mut store = Store::load()?;
            store.remove(&name)?;
            store.save()?;
            println!("Deleted '{name}'.");
        }
        Command::Set { dpi } => {
            Profile::new(dpi.clone()).validate()?;
            let mut rx = Receiver::open()?;
            let stage = current_stage(&mut rx);
            rx.set_dpi_stages(&dpi, stage)?;
            let mut store = Store::load()?;
            store.active = None;
            store.save()?;
            println!("Mouse set to {}", stages_text(&dpi));
        }
        Command::Dpis => {
            let all: Vec<String> = protocol::all_valid_dpis().map(|d| d.to_string()).collect();
            println!("{}", all.join(" "));
        }
    }
    Ok(())
}

fn apply(store: &mut Store, name: &str) -> Result<()> {
    let profile = store.get(name)?.clone();
    profile.validate()?;
    let mut rx = Receiver::open()?;
    let stage = current_stage(&mut rx);
    rx.set_dpi_stages(&profile.stages, stage)?;
    store.active = Some(name.to_string());
    store.save()?;
    println!("Applied '{name}': {}", stages_text(&profile.stages));
    Ok(())
}

/// Stage to keep the mouse on: the one the receiver last saw, else stage 1.
fn current_stage(rx: &mut Receiver) -> usize {
    rx.status().ok().and_then(|s| s.stage).map_or(1, usize::from)
}

fn stages_text(stages: &[u32]) -> String {
    let parts: Vec<String> = stages.iter().map(|d| d.to_string()).collect();
    format!("[{}] DPI", parts.join(" / "))
}
