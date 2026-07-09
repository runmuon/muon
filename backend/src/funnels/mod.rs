use axum::extract::{Path, Query, State};
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::projects::authorize_project;
use crate::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/websites/:id/funnels", get(list).post(create))
        .route(
            "/websites/:id/funnels/:fid",
            get(get_funnel).delete(delete_funnel),
        )
        .route("/websites/:id/funnels/:fid/report", get(report))
        .route("/websites/:id/goals", get(list_goals).post(create_goal))
}

#[derive(Serialize, sqlx::FromRow)]
struct Step {
    #[serde(skip)]
    funnel_id: Uuid,
    #[serde(rename = "order")]
    step_order: i32,
    name: String,
    kind: String,
    #[serde(rename = "matchValue")]
    match_value: String,
}

async fn load_steps(state: &AppState, funnel_id: Uuid) -> AppResult<Vec<Step>> {
    let steps = sqlx::query_as::<_, Step>(
        "SELECT funnel_id, step_order, name, kind::text AS kind, match_value
         FROM funnel_steps WHERE funnel_id = $1 ORDER BY step_order ASC",
    )
    .bind(funnel_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(steps)
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let rows = sqlx::query_as::<_, (Uuid, String, DateTime<Utc>)>(
        "SELECT id, name, created_at FROM funnels WHERE project_id = $1 ORDER BY created_at DESC",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|(fid, name, created)| json!({ "id": fid, "name": name, "createdAt": created }))
        .collect();
    Ok(Json(json!(out)))
}

#[derive(Deserialize)]
struct CreateFunnel {
    name: String,
    steps: Vec<CreateStep>,
}
#[derive(Deserialize)]
struct CreateStep {
    name: String,
    kind: String, // pageview | event
    #[serde(rename = "matchValue", alias = "value")]
    match_value: String,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<CreateFunnel>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    if req.steps.len() < 2 {
        return Err(AppError::BadRequest("a funnel needs at least 2 steps".into()));
    }
    for s in &req.steps {
        if s.kind != "pageview" && s.kind != "event" {
            return Err(AppError::BadRequest("step kind must be pageview or event".into()));
        }
    }
    let mut tx = state.pool.begin().await?;
    let fid: Uuid = sqlx::query_scalar(
        "INSERT INTO funnels (project_id, name) VALUES ($1, $2) RETURNING id",
    )
    .bind(id)
    .bind(&req.name)
    .fetch_one(&mut *tx)
    .await?;
    for (i, s) in req.steps.iter().enumerate() {
        sqlx::query(
            "INSERT INTO funnel_steps (funnel_id, step_order, name, kind, match_value)
             VALUES ($1,$2,$3,$4::step_kind,$5)",
        )
        .bind(fid)
        .bind(i as i32)
        .bind(&s.name)
        .bind(&s.kind)
        .bind(&s.match_value)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Json(json!({ "id": fid, "name": req.name })))
}

async fn get_funnel(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, fid)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let row = sqlx::query_as::<_, (Uuid, String)>(
        "SELECT id, name FROM funnels WHERE id = $1 AND project_id = $2",
    )
    .bind(fid)
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    let steps = load_steps(&state, fid).await?;
    Ok(Json(json!({ "id": row.0, "name": row.1, "steps": steps })))
}

async fn delete_funnel(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, fid)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    sqlx::query("DELETE FROM funnels WHERE id = $1 AND project_id = $2")
        .bind(fid)
        .bind(id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct ReportParams {
    #[serde(rename = "startAt")]
    start_at: Option<i64>,
    #[serde(rename = "endAt")]
    end_at: Option<i64>,
}

/// Compute a strict sequential funnel: a session counts for step i only if it
/// matched steps 0..i in chronological order.
async fn report(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, fid)): Path<(Uuid, Uuid)>,
    Query(p): Query<ReportParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let steps = load_steps(&state, fid).await?;
    if steps.is_empty() {
        return Err(AppError::NotFound);
    }
    let end = p
        .end_at
        .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
        .unwrap_or_else(Utc::now);
    let start = p
        .start_at
        .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
        .unwrap_or_else(|| end - chrono::Duration::days(30));

    // eligible: session_id -> cursor timestamp (time it reached the previous step)
    let mut eligible: std::collections::HashMap<Uuid, DateTime<Utc>> =
        std::collections::HashMap::new();
    let mut results: Vec<Value> = Vec::with_capacity(steps.len());

    for (i, step) in steps.iter().enumerate() {
        let (event_type, col) = if step.kind == "pageview" {
            ("page_view", "url_path")
        } else {
            ("custom", "event_name")
        };
        let matches = sqlx::query_as::<_, (Uuid, DateTime<Utc>)>(&format!(
            "SELECT session_id, min(created_at) AS ts FROM events
             WHERE project_id = $1 AND created_at >= $2 AND created_at < $3
               AND event_type = $4 AND {col} = $5
             GROUP BY session_id"
        ))
        .bind(id)
        .bind(start)
        .bind(end)
        .bind(event_type)
        .bind(&step.match_value)
        .fetch_all(&state.pool)
        .await?;

        if i == 0 {
            eligible = matches.into_iter().collect();
        } else {
            let m: std::collections::HashMap<Uuid, DateTime<Utc>> = matches.into_iter().collect();
            eligible.retain(|sid, cursor| match m.get(sid) {
                Some(ts) if ts >= cursor => {
                    *cursor = *ts;
                    true
                }
                _ => false,
            });
        }

        let count = eligible.len() as i64;
        let first = results
            .first()
            .and_then(|v: &Value| v["visitors"].as_i64())
            .unwrap_or(count);
        let rate = if first > 0 {
            (count as f64 / first as f64) * 100.0
        } else {
            0.0
        };
        results.push(json!({
            "order": step.step_order,
            "name": step.name,
            "kind": step.kind,
            "matchValue": step.match_value,
            "visitors": count,
            "conversionRate": (rate * 10.0).round() / 10.0,
        }));
    }

    Ok(Json(json!({ "steps": results })))
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct CreateGoal {
    name: String,
    kind: String, // pageview | event
    #[serde(rename = "matchValue", alias = "value")]
    match_value: String,
}

async fn create_goal(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<CreateGoal>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    if req.kind != "pageview" && req.kind != "event" {
        return Err(AppError::BadRequest("goal kind must be pageview or event".into()));
    }
    let gid: Uuid = sqlx::query_scalar(
        "INSERT INTO goals (project_id, name, kind, match_value)
         VALUES ($1,$2,$3::step_kind,$4) RETURNING id",
    )
    .bind(id)
    .bind(&req.name)
    .bind(&req.kind)
    .bind(&req.match_value)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(json!({ "id": gid, "name": req.name, "kind": req.kind, "matchValue": req.match_value })))
}

#[derive(Deserialize)]
struct GoalRange {
    #[serde(rename = "startAt")]
    start_at: Option<i64>,
    #[serde(rename = "endAt")]
    end_at: Option<i64>,
}

async fn list_goals(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(p): Query<GoalRange>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let end = p
        .end_at
        .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
        .unwrap_or_else(Utc::now);
    let start = p
        .start_at
        .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
        .unwrap_or_else(|| end - chrono::Duration::days(30));

    let goals = sqlx::query_as::<_, (Uuid, String, String, String)>(
        "SELECT id, name, kind::text, match_value FROM goals WHERE project_id = $1 ORDER BY created_at",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await?;

    let mut out = Vec::new();
    for (gid, name, kind, mv) in goals {
        let (event_type, col) = if kind == "pageview" {
            ("page_view", "url_path")
        } else {
            ("custom", "event_name")
        };
        let completions: i64 = sqlx::query_scalar(&format!(
            "SELECT count(DISTINCT session_id) FROM events
             WHERE project_id = $1 AND created_at >= $2 AND created_at < $3
               AND event_type = $4 AND {col} = $5"
        ))
        .bind(id)
        .bind(start)
        .bind(end)
        .bind(event_type)
        .bind(&mv)
        .fetch_one(&state.pool)
        .await?;
        out.push(json!({
            "id": gid, "name": name, "kind": kind, "matchValue": mv, "completions": completions
        }));
    }
    Ok(Json(json!(out)))
}
