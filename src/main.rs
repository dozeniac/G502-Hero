//! dm220: set DPI stages and switch sensitivity profiles on a Deltaco Gaming DM220 mouse,
//! without Deltaco's own software.

mod device;
mod profiles;
mod protocol;

use anyhow::{Result, anyhow};
use clap::{Parser, Subcommand};
use device::Receiver;
use profiles::{Profile, Store};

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
                Some(name) => println!("Active profile:    {name} {}", stages_text(store.get(name)?)),
                None => println!("Active profile:    none set by this tool yet"),
            }
        }
        Command::List => {
            let store = Store::load()?;
            for (name, profile) in &store.profiles {
                let marker = if store.active.as_deref() == Some(name) { "*" } else { " " };
                println!("{marker} {name:<16} {}", stages_text(profile));
            }
            println!("\nSaved in {}", Store::path()?.display());
        }
        Command::Apply { name } => {
            let mut store = Store::load()?;
            apply(&mut store, &name)?;
        }
        Command::Next => {
            let mut store = Store::load()?;
            let names: Vec<String> = store.profiles.keys().cloned().collect();
            if names.is_empty() {
                return Err(anyhow!("No profiles saved yet. Use `dm220 save`."));
            }
            let current = store.active.as_ref().and_then(|a| names.iter().position(|n| n == a));
            let next = names[current.map_or(0, |i| (i + 1) % names.len())].clone();
            apply(&mut store, &next)?;
        }
        Command::Save { name, dpi, apply: write_now } => {
            validate(&dpi)?;
            let mut store = Store::load()?;
            store.profiles.insert(name.clone(), Profile { stages: dpi });
            store.save()?;
            println!("Saved '{name}'.");
            if write_now {
                apply(&mut store, &name)?;
            }
        }
        Command::Delete { name } => {
            let mut store = Store::load()?;
            store.get(&name)?;
            store.profiles.remove(&name);
            if store.active.as_deref() == Some(name.as_str()) {
                store.active = None;
            }
            store.save()?;
            println!("Deleted '{name}'.");
        }
        Command::Set { dpi } => {
            validate(&dpi)?;
            Receiver::open()?.set_dpi_stages(&dpi)?;
            let mut store = Store::load()?;
            store.active = None;
            store.save()?;
            println!("Mouse set to {}", stages_text(&Profile { stages: dpi }));
        }
        Command::Dpis => {
            let all: Vec<String> = protocol::all_valid_dpis().map(|d| d.to_string()).collect();
            println!("{}", all.join(" "));
        }
    }
    Ok(())
}

fn apply(store: &mut Store, name: &str) -> Result<()> {
    let stages = store.get(name)?.stages.clone();
    validate(&stages)?;
    Receiver::open()?.set_dpi_stages(&stages)?;
    store.active = Some(name.to_string());
    store.save()?;
    println!("Applied '{name}': {}", stages_text(&Profile { stages }));
    Ok(())
}

/// Checks every value before anything is sent, so a typo never half-writes the mouse.
fn validate(stages: &[u32]) -> Result<()> {
    for &dpi in stages {
        protocol::dpi_to_code(dpi).map_err(|e| anyhow!(e))?;
    }
    Ok(())
}

fn stages_text(profile: &Profile) -> String {
    let parts: Vec<String> = profile.stages.iter().map(|d| d.to_string()).collect();
    format!("[{}] DPI", parts.join(" / "))
}
