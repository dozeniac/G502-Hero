//! Named DPI profiles, saved as TOML in the user's config folder
//! (`%APPDATA%\dm220\profiles.toml` on Windows).

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;

const APP_DIR: &str = "dm220";
const FILE_NAME: &str = "profiles.toml";

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Store {
    /// Name of the profile last written to the mouse.
    #[serde(default)]
    pub active: Option<String>,
    #[serde(default)]
    pub profiles: BTreeMap<String, Profile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    /// DPI per stage, in the order the DPI button cycles through them.
    pub stages: Vec<u32>,
}

impl Store {
    pub fn path() -> Result<PathBuf> {
        let base = dirs::config_dir().context("No config folder found")?;
        Ok(base.join(APP_DIR).join(FILE_NAME))
    }

    pub fn load() -> Result<Self> {
        let path = Self::path()?;
        if !path.exists() {
            return Ok(Self::with_defaults());
        }
        let text = std::fs::read_to_string(&path).with_context(|| format!("Reading {}", path.display()))?;
        toml::from_str(&text).with_context(|| format!("{} is not valid", path.display()))
    }

    pub fn save(&self) -> Result<()> {
        let path = Self::path()?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&path, toml::to_string_pretty(self)?)
            .with_context(|| format!("Writing {}", path.display()))
    }

    /// Starter profiles so `apply` works right away.
    fn with_defaults() -> Self {
        let mut s = Self::default();
        // Deltaco's factory stages, per the DM220 manual.
        s.profiles.insert("factory".into(), Profile { stages: vec![400, 800, 1600, 2400, 4800] });
        // The stages this mouse had before the tool existed.
        s.profiles.insert("original".into(), Profile { stages: vec![300, 400, 500, 700, 800] });
        s
    }

    pub fn get(&self, name: &str) -> Result<&Profile> {
        match self.profiles.get(name) {
            Some(p) => Ok(p),
            None => bail!("No profile named '{name}'. Run `dm220 list` to see them."),
        }
    }
}
