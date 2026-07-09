use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{create_user_with_workspace, issue_token, verify_password, AuthUser};
use crate::error::{AppError, AppResult};
use crate::AppState;

#[derive(Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub display_name: String,
}

/// Umami sends `{ username, password }`; we accept either `email` or `username`.
#[derive(Deserialize)]
pub struct LoginRequest {
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    pub password: String,
}

#[derive(Serialize)]
pub struct UserView {
    pub id: Uuid,
    pub email: String,
    pub username: String,
    pub display_name: String,
}

#[derive(Serialize)]
pub struct AuthResponse {
    pub token: String,
    pub user: UserView,
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> AppResult<Json<AuthResponse>> {
    let (user_id, _ws) =
        create_user_with_workspace(&state.pool, &req.email, &req.password, &req.display_name)
            .await?;
    let token = issue_token(&state.config.jwt_secret, user_id).map_err(AppError::Other)?;
    let email = req.email.trim().to_lowercase();
    Ok(Json(AuthResponse {
        token,
        user: UserView {
            id: user_id,
            username: email.clone(),
            email,
            display_name: req.display_name,
        },
    }))
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> AppResult<Json<AuthResponse>> {
    let identifier = req
        .email
        .or(req.username)
        .ok_or_else(|| AppError::BadRequest("email or username required".into()))?
        .trim()
        .to_lowercase();

    let row: Option<(Uuid, String, String)> =
        sqlx::query_as("SELECT id, password_hash, display_name FROM users WHERE email = $1")
            .bind(&identifier)
            .fetch_optional(&state.pool)
            .await?;

    let (user_id, hash, display_name) = row.ok_or(AppError::Unauthorized)?;
    if !verify_password(&req.password, &hash) {
        return Err(AppError::Unauthorized);
    }
    let token = issue_token(&state.config.jwt_secret, user_id).map_err(AppError::Other)?;
    Ok(Json(AuthResponse {
        token,
        user: UserView {
            id: user_id,
            username: identifier.clone(),
            email: identifier,
            display_name,
        },
    }))
}

pub async fn me(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<UserView>> {
    let row: Option<(Uuid, String, String)> =
        sqlx::query_as("SELECT id, email, display_name FROM users WHERE id = $1")
            .bind(user.user_id)
            .fetch_optional(&state.pool)
            .await?;
    let (id, email, display_name) = row.ok_or(AppError::Unauthorized)?;
    Ok(Json(UserView {
        id,
        username: email.clone(),
        email,
        display_name,
    }))
}
