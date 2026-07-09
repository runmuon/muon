pub mod extract;
pub mod util;

use axum::extract::{ConnectInfo, State};
use axum::http::HeaderMap;
use axum::Json;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::SocketAddr;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::AppState;
use extract::LenientJson;
use util::ClientInfo;

const SESSION_WINDOW_MINUTES: i64 = 30;

/// Normalised input to the shared ingestion pipeline.
#[derive(Debug, Default)]
struct Ingest {
    project_id: Uuid,
    ip: String,
    user_agent: String,
    country: Option<String>,
    event_type: String, // page_view | custom | browser_error
    event_name: Option<String>,
    url: Option<String>,
    title: Option<String>,
    hostname: Option<String>,
    referrer: Option<String>,
    screen: Option<String>,
    language: Option<String>,
    tag: Option<String>,
    distinct_id: Option<String>,
    release: Option<String>,
    properties: Value,
    // browser_error specifics
    error_message: Option<String>,
    error_page: Option<String>,
    cache_token: Option<String>,
    timestamp: Option<DateTime<Utc>>,
}

struct IngestResult {
    session_id: Uuid,
    visitor_id: Uuid,
    cache: String,
}

/// Cache token claims: an opaque (to the tracker) JWT that lets us skip
/// session re-resolution on subsequent hits — same role as Umami's x-umami-cache.
#[derive(Serialize, Deserialize)]
struct CacheClaims {
    sid: Uuid,
    vid: Uuid,
    exp: i64,
}

fn issue_cache(secret: &str, session_id: Uuid, visitor_id: Uuid) -> String {
    let claims = CacheClaims {
        sid: session_id,
        vid: visitor_id,
        exp: (Utc::now() + chrono::Duration::minutes(SESSION_WINDOW_MINUTES)).timestamp(),
    };
    jsonwebtoken::encode(
        &jsonwebtoken::Header::default(),
        &claims,
        &jsonwebtoken::EncodingKey::from_secret(secret.as_bytes()),
    )
    .unwrap_or_default()
}

fn parse_cache(secret: &str, token: &str) -> Option<CacheClaims> {
    jsonwebtoken::decode::<CacheClaims>(
        token,
        &jsonwebtoken::DecodingKey::from_secret(secret.as_bytes()),
        &jsonwebtoken::Validation::default(),
    )
    .ok()
    .map(|d| d.claims)
}

fn client_ip(headers: &HeaderMap, socket: SocketAddr) -> String {
    for h in ["x-forwarded-for", "x-real-ip"] {
        if let Some(v) = headers.get(h).and_then(|v| v.to_str().ok()) {
            if let Some(first) = v.split(',').next() {
                let t = first.trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
        }
    }
    socket.ip().to_string()
}

fn header_country(headers: &HeaderMap) -> Option<String> {
    for h in [
        "cf-ipcountry",
        "x-vercel-ip-country",
        "x-umami-client-country",
        "cloudfront-viewer-country",
    ] {
        if let Some(v) = headers.get(h).and_then(|v| v.to_str().ok()) {
            let v = v.trim();
            if !v.is_empty() && v != "XX" {
                return Some(v.to_uppercase());
            }
        }
    }
    None
}

fn is_bot(ua: &str) -> bool {
    let ua = ua.to_lowercase();
    ["bot", "spider", "crawl", "slurp", "headless", "phantom", "curl/", "wget/"]
        .iter()
        .any(|s| ua.contains(s))
}

/// Shared ingestion pipeline: resolve visitor + session, insert the event, and
/// (for errors) the browser_errors row. Returns ids + a fresh cache token.
async fn ingest(state: &AppState, input: Ingest) -> AppResult<IngestResult> {
    // Project (Umami "website") must exist.
    let exists: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM projects WHERE id = $1")
        .bind(input.project_id)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::BadRequest("Website not found.".into()));
    }

    let ci: ClientInfo = util::parse_user_agent(&input.user_agent);
    let (url_path, url_query) = match &input.url {
        Some(u) => util::split_url(u),
        None => (None, None),
    };
    let referrer_domain = input
        .referrer
        .as_deref()
        .and_then(util::referrer_domain);
    let now = input.timestamp.unwrap_or_else(Utc::now);

    // Visitor upsert (privacy-preserving daily hash of ip+ua).
    let vhash = util::visitor_hash(
        &state.config.tracker_salt,
        &input.project_id.to_string(),
        &input.ip,
        &input.user_agent,
    );
    let visitor_id: Uuid = sqlx::query_scalar(
        "INSERT INTO visitors (project_id, visitor_hash, external_id, last_seen)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (project_id, visitor_hash)
         DO UPDATE SET last_seen = EXCLUDED.last_seen,
                       external_id = COALESCE(EXCLUDED.external_id, visitors.external_id)
         RETURNING id",
    )
    .bind(input.project_id)
    .bind(&vhash)
    .bind(&input.distinct_id)
    .bind(now)
    .fetch_one(&state.pool)
    .await?;

    // Session: reuse from a valid cache token, else find a recent open session,
    // else create a new one carrying entry context.
    let cached = input
        .cache_token
        .as_deref()
        .and_then(|t| parse_cache(&state.config.jwt_secret, t))
        .filter(|c| c.vid == visitor_id);

    let session_id: Uuid = if let Some(c) = cached {
        sqlx::query("UPDATE sessions SET last_seen_at = $2 WHERE id = $1")
            .bind(c.sid)
            .bind(now)
            .execute(&state.pool)
            .await?;
        c.sid
    } else {
        let recent: Option<(Uuid,)> = sqlx::query_as(
            "SELECT id FROM sessions
             WHERE project_id = $1 AND visitor_id = $2 AND last_seen_at > $3
             ORDER BY last_seen_at DESC LIMIT 1",
        )
        .bind(input.project_id)
        .bind(visitor_id)
        .bind(now - chrono::Duration::minutes(SESSION_WINDOW_MINUTES))
        .fetch_optional(&state.pool)
        .await?;

        if let Some((sid,)) = recent {
            sqlx::query("UPDATE sessions SET last_seen_at = $2 WHERE id = $1")
                .bind(sid)
                .bind(now)
                .execute(&state.pool)
                .await?;
            sid
        } else {
            sqlx::query_scalar(
                "INSERT INTO sessions
                   (project_id, visitor_id, started_at, last_seen_at, referrer_domain,
                    browser, os, device, screen, language, country, release)
                 VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
            )
            .bind(input.project_id)
            .bind(visitor_id)
            .bind(now)
            .bind(&referrer_domain)
            .bind(&ci.browser)
            .bind(&ci.os)
            .bind(&ci.device)
            .bind(&input.screen)
            .bind(&input.language)
            .bind(&input.country)
            .bind(&input.release)
            .fetch_one(&state.pool)
            .await?
        }
    };

    // Insert the event.
    let event_id: Uuid = sqlx::query_scalar(
        "INSERT INTO events
           (project_id, session_id, visitor_id, event_type, event_name, url_path, url_query,
            page_title, hostname, referrer, referrer_domain, browser, os, device, country,
            language, release, properties, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
         RETURNING id",
    )
    .bind(input.project_id)
    .bind(session_id)
    .bind(visitor_id)
    .bind(&input.event_type)
    .bind(&input.event_name)
    .bind(input.error_page.as_ref().or(url_path.as_ref()))
    .bind(&url_query)
    .bind(&input.title)
    .bind(&input.hostname)
    .bind(&input.referrer)
    .bind(&referrer_domain)
    .bind(&ci.browser)
    .bind(&ci.os)
    .bind(&ci.device)
    .bind(&input.country)
    .bind(&input.language)
    .bind(&input.release)
    .bind(&input.properties)
    .bind(now)
    .fetch_one(&state.pool)
    .await?;

    // Normalise custom-event properties for filtering.
    if input.event_type == "custom" {
        if let Value::Object(map) = &input.properties {
            for (k, v) in map.iter() {
                let (s, n) = match v {
                    Value::String(s) => (Some(s.clone()), None),
                    Value::Number(n) => (Some(v.to_string()), n.as_f64()),
                    Value::Bool(b) => (Some(b.to_string()), None),
                    _ => continue,
                };
                let _ = sqlx::query(
                    "INSERT INTO event_properties (event_id, key, string_value, number_value)
                     VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
                )
                .bind(event_id)
                .bind(k)
                .bind(s)
                .bind(n)
                .execute(&state.pool)
                .await;
            }
        }
    }

    // Browser error side table.
    if input.event_type == "browser_error" {
        let error_type = input.event_name.clone().unwrap_or_else(|| "Error".into());
        let message = input.error_message.clone().unwrap_or_default();
        let fingerprint = util::error_fingerprint(&error_type, &message);
        sqlx::query(
            "INSERT INTO browser_errors
               (project_id, session_id, visitor_id, error_type, message, message_fingerprint,
                page, browser, os, release, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        )
        .bind(input.project_id)
        .bind(session_id)
        .bind(visitor_id)
        .bind(&error_type)
        .bind(&message)
        .bind(&fingerprint)
        .bind(input.error_page.as_ref().or(url_path.as_ref()))
        .bind(&ci.browser)
        .bind(&ci.os)
        .bind(&input.release)
        .bind(now)
        .execute(&state.pool)
        .await?;
    }

    let cache = issue_cache(&state.config.jwt_secret, session_id, visitor_id);
    Ok(IngestResult {
        session_id,
        visitor_id,
        cache,
    })
}

// ---------------------------------------------------------------------------
// Umami-compatible endpoint: POST /api/send
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct UmamiSend {
    #[serde(default = "default_type")]
    r#type: String,
    payload: UmamiPayload,
}

fn default_type() -> String {
    "event".to_string()
}

#[derive(Deserialize, Default)]
pub struct UmamiPayload {
    website: Option<Uuid>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    referrer: Option<String>,
    #[serde(default)]
    hostname: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    screen: Option<String>,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    tag: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    data: Option<Value>,
}

pub async fn send(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    LenientJson(body): LenientJson<UmamiSend>,
) -> AppResult<Json<Value>> {
    let ua = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    if is_bot(&ua) {
        return Ok(Json(json!({ "beep": "boop" })));
    }

    let website = body
        .payload
        .website
        .ok_or_else(|| AppError::BadRequest("Website not found.".into()))?;

    // Umami: type 'event' with a name → custom event; without → pageview.
    let event_type = match body.r#type.as_str() {
        "identify" => "identify",
        _ if body.payload.name.is_some() => "custom",
        _ => "page_view",
    };
    if event_type == "identify" {
        // identify just associates distinctId with the visitor; treated as pageview-less.
    }

    let cache_token = headers
        .get("x-umami-cache")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let input = Ingest {
        project_id: website,
        ip: client_ip(&headers, socket),
        user_agent: ua,
        country: header_country(&headers),
        event_type: if event_type == "identify" {
            "page_view".to_string()
        } else {
            event_type.to_string()
        },
        event_name: body.payload.name.clone(),
        url: body.payload.url.clone(),
        title: body.payload.title.clone(),
        hostname: body.payload.hostname.clone(),
        referrer: body.payload.referrer.clone().filter(|s| !s.is_empty()),
        screen: body.payload.screen.clone(),
        language: body.payload.language.clone(),
        tag: body.payload.tag.clone(),
        distinct_id: body.payload.id.clone(),
        properties: body.payload.data.clone().unwrap_or_else(|| json!({})),
        cache_token,
        ..Default::default()
    };

    let result = ingest(&state, input).await?;
    Ok(Json(json!({
        "cache": result.cache,
        "sessionId": result.session_id,
        "visitId": result.session_id,
    })))
}

// ---------------------------------------------------------------------------
// Muon-native endpoint: POST /api/track (normalized event format)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct TrackRequest {
    #[serde(alias = "project_id")]
    pub project: Uuid,
    #[serde(default = "default_track_type")]
    pub r#type: String, // page_view | custom | browser_error
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub referrer: Option<String>,
    #[serde(default)]
    pub hostname: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub screen: Option<String>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub release: Option<String>,
    #[serde(default, alias = "distinctId")]
    pub distinct_id: Option<String>,
    #[serde(default)]
    pub properties: Option<Value>,
    // browser_error fields
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub page: Option<String>,
}

fn default_track_type() -> String {
    "page_view".to_string()
}

pub async fn track(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    LenientJson(body): LenientJson<TrackRequest>,
) -> AppResult<Json<Value>> {
    let ua = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    if is_bot(&ua) {
        return Ok(Json(json!({ "beep": "boop" })));
    }

    let cache_token = headers
        .get("x-umami-cache")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let input = build_ingest(
        &body,
        client_ip(&headers, socket),
        ua,
        header_country(&headers),
        cache_token,
    );

    let result = ingest(&state, input).await?;
    Ok(Json(json!({
        "cache": result.cache,
        "sessionId": result.session_id,
        "visitId": result.session_id,
    })))
}

/// Map a canonical track event into the shared ingestion input.
fn build_ingest(
    req: &TrackRequest,
    ip: String,
    user_agent: String,
    country: Option<String>,
    cache_token: Option<String>,
) -> Ingest {
    let event_type = match req.r#type.as_str() {
        "browser_error" => "browser_error",
        "custom" => "custom",
        _ => "page_view",
    };
    Ingest {
        project_id: req.project,
        ip,
        user_agent,
        country,
        event_type: event_type.to_string(),
        event_name: req.name.clone(),
        url: req.url.clone(),
        title: req.title.clone(),
        hostname: req.hostname.clone(),
        referrer: req.referrer.clone().filter(|s| !s.is_empty()),
        screen: req.screen.clone(),
        language: req.language.clone(),
        distinct_id: req.distinct_id.clone(),
        release: req.release.clone(),
        properties: req.properties.clone().unwrap_or_else(|| json!({})),
        error_message: req.message.clone(),
        error_page: req.page.clone(),
        cache_token,
        ..Default::default()
    }
}

/// Batch ingestion: accepts `{ "events": [...] }` or a bare `[...]` array of
/// canonical track events. Designed for SDKs that buffer offline and flush in
/// one gzip'd request. Max 1000 events per batch.
#[derive(Deserialize)]
#[serde(untagged)]
pub enum BatchBody {
    Wrapped { events: Vec<TrackRequest> },
    Bare(Vec<TrackRequest>),
}

pub async fn track_batch(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    LenientJson(body): LenientJson<BatchBody>,
) -> AppResult<Json<Value>> {
    let events = match body {
        BatchBody::Wrapped { events } => events,
        BatchBody::Bare(v) => v,
    };
    if events.len() > 1000 {
        return Err(AppError::BadRequest(
            "batch too large: max 1000 events".into(),
        ));
    }

    let ua = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    if is_bot(&ua) {
        return Ok(Json(json!({ "beep": "boop", "processed": 0 })));
    }

    let ip = client_ip(&headers, socket);
    let country = header_country(&headers);
    let mut cache = headers
        .get("x-umami-cache")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    // Events from one batch share a client; chain the cache token so they
    // collapse into the same session instead of re-resolving each time.
    let mut processed = 0u32;
    for ev in &events {
        let input = build_ingest(ev, ip.clone(), ua.clone(), country.clone(), cache.clone());
        if let Ok(r) = ingest(&state, input).await {
            processed += 1;
            cache = Some(r.cache);
        }
    }
    Ok(Json(json!({ "processed": processed, "cache": cache })))
}
