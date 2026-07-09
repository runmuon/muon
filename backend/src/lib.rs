use axum::routing::{get, post};
use axum::Router;
use sqlx::PgPool;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

pub mod analytics;
pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod funnels;
pub mod import;
pub mod projects;
pub mod seed;
pub mod tracking;

pub use config::Config;

/// Shared application state handed to every handler.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: std::sync::Arc<Config>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config) -> Self {
        Self {
            pool,
            config: std::sync::Arc::new(config),
        }
    }
}

async fn health() -> &'static str {
    "ok"
}

async fn heartbeat() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({ "ok": true }))
}

/// Umami-compatible public config the frontend fetches on load.
async fn app_config() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({
        "cloudMode": false,
        "privateMode": false,
        "telemetryDisabled": true,
        "updatesDisabled": true,
        "trackerScriptName": "tracker.js",
        "faviconUrl": null,
        "linksUrl": null,
        "pixelsUrl": null,
        "product": "muon",
    }))
}

/// Build the full application router.
pub fn app(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let api = Router::new()
        .route("/health", get(health))
        .route("/heartbeat", get(heartbeat))
        .route("/config", get(app_config))
        // auth
        .route("/auth/register", post(auth::handlers::register))
        .route("/auth/login", post(auth::handlers::login))
        .route("/auth/me", get(auth::handlers::me))
        .route("/me", get(auth::handlers::me))
        // ingestion
        .route("/send", post(tracking::send))
        .route("/track", post(tracking::track))
        .route("/track/batch", post(tracking::track_batch))
        // websites (a.k.a. projects)
        .route(
            "/websites",
            get(projects::list).post(projects::create),
        )
        .route(
            "/websites/:id",
            get(projects::get).post(projects::update).delete(projects::delete),
        )
        // muon-native alias
        .route(
            "/projects",
            get(projects::list).post(projects::create),
        )
        .route(
            "/projects/:id",
            get(projects::get).post(projects::update).delete(projects::delete),
        )
        .merge(analytics::routes())
        .merge(funnels::routes());

    Router::new()
        .nest("/api", api)
        .layer(cors)
        // transparently decompress gzip request bodies (SDK batch flushes)
        .layer(tower_http::decompression::RequestDecompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
