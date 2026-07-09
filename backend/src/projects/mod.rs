use axum::extract::{Path, Query, State};
use axum::Json;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::AppState;

/// A project ("website" in the Umami-compatible API).
#[derive(Serialize, sqlx::FromRow)]
pub struct Website {
    pub id: Uuid,
    pub name: String,
    pub domain: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: DateTime<Utc>,
    pub kind: String,
    #[serde(rename = "workspaceId")]
    pub workspace_id: Uuid,
    #[serde(rename = "shareId")]
    pub share_id: Option<String>,
}

/// Resolve the caller's default workspace, verifying membership.
pub async fn default_workspace(pool: &PgPool, user_id: Uuid) -> AppResult<Uuid> {
    let row: Option<(Uuid,)> = sqlx::query_as(
        "SELECT workspace_id FROM workspace_members WHERE user_id = $1
         ORDER BY created_at ASC LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    row.map(|r| r.0).ok_or(AppError::Forbidden)
}

/// Verify the caller may access a project, returning its workspace id.
pub async fn authorize_project(
    pool: &PgPool,
    user_id: Uuid,
    project_id: Uuid,
) -> AppResult<()> {
    let ok: Option<(Uuid,)> = sqlx::query_as(
        "SELECT p.id FROM projects p
         JOIN workspace_members m ON m.workspace_id = p.workspace_id
         WHERE p.id = $1 AND m.user_id = $2",
    )
    .bind(project_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    ok.map(|_| ()).ok_or(AppError::NotFound)
}

#[derive(Deserialize)]
pub struct ListParams {
    #[serde(default)]
    search: Option<String>,
    #[serde(default = "default_page")]
    page: i64,
    #[serde(rename = "pageSize", default = "default_page_size")]
    page_size: i64,
}
fn default_page() -> i64 {
    1
}
fn default_page_size() -> i64 {
    20
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Query(params): Query<ListParams>,
) -> AppResult<Json<Value>> {
    let search = format!("%{}%", params.search.unwrap_or_default());
    let page = params.page.max(1);
    let page_size = params.page_size.clamp(1, 200);
    let offset = (page - 1) * page_size;

    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM projects p
         JOIN workspace_members m ON m.workspace_id = p.workspace_id
         WHERE m.user_id = $1 AND p.name ILIKE $2",
    )
    .bind(user.user_id)
    .bind(&search)
    .fetch_one(&state.pool)
    .await?;

    let rows: Vec<Website> = sqlx::query_as(
        "SELECT p.id, p.name, p.domain, p.created_at, p.kind::text AS kind,
                p.workspace_id, NULL::text AS share_id
         FROM projects p
         JOIN workspace_members m ON m.workspace_id = p.workspace_id
         WHERE m.user_id = $1 AND p.name ILIKE $2
         ORDER BY p.created_at DESC
         LIMIT $3 OFFSET $4",
    )
    .bind(user.user_id)
    .bind(&search)
    .bind(page_size)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(json!({
        "data": rows,
        "count": count,
        "page": page,
        "pageSize": page_size,
    })))
}

#[derive(Deserialize)]
pub struct CreateWebsite {
    pub name: String,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateWebsite>,
) -> AppResult<Json<Website>> {
    if req.name.trim().is_empty() {
        return Err(AppError::BadRequest("name is required".into()));
    }
    let ws = default_workspace(&state.pool, user.user_id).await?;
    let kind = req.kind.as_deref().unwrap_or("web");
    let valid = ["web", "ios", "android", "backend", "desktop"];
    if !valid.contains(&kind) {
        return Err(AppError::BadRequest("invalid project kind".into()));
    }

    let website: Website = sqlx::query_as(
        "INSERT INTO projects (workspace_id, name, domain, kind)
         VALUES ($1, $2, $3, $4::project_kind)
         RETURNING id, name, domain, created_at, kind::text AS kind,
                   workspace_id, NULL::text AS share_id",
    )
    .bind(ws)
    .bind(req.name.trim())
    .bind(&req.domain)
    .bind(kind)
    .fetch_one(&state.pool)
    .await?;

    // default tracking key
    let _ = sqlx::query("INSERT INTO tracking_keys (project_id) VALUES ($1)")
        .bind(website.id)
        .execute(&state.pool)
        .await;

    Ok(Json(website))
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Website>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let website: Website = sqlx::query_as(
        "SELECT id, name, domain, created_at, kind::text AS kind, workspace_id,
                NULL::text AS share_id
         FROM projects WHERE id = $1",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(website))
}

#[derive(Deserialize)]
pub struct UpdateWebsite {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateWebsite>,
) -> AppResult<Json<Website>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let website: Website = sqlx::query_as(
        "UPDATE projects
         SET name = COALESCE($2, name), domain = COALESCE($3, domain)
         WHERE id = $1
         RETURNING id, name, domain, created_at, kind::text AS kind, workspace_id,
                   NULL::text AS share_id",
    )
    .bind(id)
    .bind(&req.name)
    .bind(&req.domain)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(website))
}

pub async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    sqlx::query("DELETE FROM projects WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}
