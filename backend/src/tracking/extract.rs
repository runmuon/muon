//! A JSON body extractor that accepts the payload regardless of `Content-Type`.
//!
//! Browser trackers deliver events with `navigator.sendBeacon`, which can only
//! issue CORS "simple requests". `application/json` is NOT a CORS-safelisted
//! content type, so cross-origin a JSON beacon triggers a preflight that beacon
//! cannot perform — the event is silently dropped. Every browser analytics
//! tracker (Umami, Plausible, GA) therefore sends the JSON body as `text/plain`
//! (a safelisted type → no preflight → works cross-origin everywhere).
//!
//! Axum's built-in `Json` extractor rejects anything that is not
//! `application/json` with 415, so the ingest endpoints use this lenient
//! extractor instead: it reads the raw bytes and parses them as JSON no matter
//! what `Content-Type` (or none) the client sent.

use axum::body::Bytes;
use axum::extract::FromRequest;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::de::DeserializeOwned;
use serde_json::json;

pub struct LenientJson<T>(pub T);

#[axum::async_trait]
impl<S, T> FromRequest<S> for LenientJson<T>
where
    S: Send + Sync,
    T: DeserializeOwned,
{
    type Rejection = Response;

    async fn from_request(req: axum::extract::Request, state: &S) -> Result<Self, Self::Rejection> {
        // Bytes never fails on content-type; only on a broken body stream.
        let bytes = Bytes::from_request(req, state).await.map_err(|e| {
            (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response()
        })?;
        match serde_json::from_slice::<T>(&bytes) {
            Ok(value) => Ok(LenientJson(value)),
            Err(e) => Err((
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("invalid JSON body: {e}") })),
            )
                .into_response()),
        }
    }
}
