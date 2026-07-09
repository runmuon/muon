use std::env;

/// Runtime configuration, loaded from environment variables.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    /// Salt mixed into the visitor hash so raw IPs are never stored.
    pub tracker_salt: String,
    pub bind: String,
    /// Optional directory of built frontend assets to serve as a SPA.
    pub frontend_dir: Option<String>,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        Ok(Self {
            database_url: env::var("DATABASE_URL")
                .map_err(|_| anyhow::anyhow!("DATABASE_URL is required"))?,
            jwt_secret: env::var("MUON_JWT_SECRET")
                .or_else(|_| env::var("APP_SECRET")) // Umami-compatible fallback
                .unwrap_or_else(|_| "muon-insecure-dev-secret".to_string()),
            tracker_salt: env::var("MUON_TRACKER_SALT")
                .unwrap_or_else(|_| "muon-tracker-salt".to_string()),
            bind: env::var("MUON_BIND").unwrap_or_else(|_| "0.0.0.0:8080".to_string()),
            frontend_dir: env::var("MUON_FRONTEND_DIR").ok(),
        })
    }

    /// Config for tests: caller supplies the database url.
    pub fn for_test(database_url: impl Into<String>) -> Self {
        Self {
            database_url: database_url.into(),
            jwt_secret: "test-secret".to_string(),
            tracker_salt: "test-salt".to_string(),
            bind: "127.0.0.1:0".to_string(),
            frontend_dir: None,
        }
    }
}
