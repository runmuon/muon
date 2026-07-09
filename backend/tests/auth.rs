mod common;

#[tokio::test]
async fn health_ok() {
    let app = common::spawn().await;
    let resp = app.client.get(app.url("/api/health")).send().await.unwrap();
    assert_eq!(resp.status(), 200);
    assert_eq!(resp.text().await.unwrap(), "ok");
}

#[tokio::test]
async fn register_returns_token_and_user() {
    let app = common::spawn().await;
    let email = format!("reg-{}@example.com", uuid::Uuid::new_v4().simple());
    let resp = app
        .client
        .post(app.url("/api/auth/register"))
        .json(&serde_json::json!({ "email": email, "password": "password123" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert!(body["token"].as_str().is_some());
    assert_eq!(body["user"]["email"], email);
}

#[tokio::test]
async fn register_rejects_duplicate_email() {
    let app = common::spawn().await;
    let email = format!("dup-{}@example.com", uuid::Uuid::new_v4().simple());
    let payload = serde_json::json!({ "email": email, "password": "password123" });
    let first = app
        .client
        .post(app.url("/api/auth/register"))
        .json(&payload)
        .send()
        .await
        .unwrap();
    assert_eq!(first.status(), 200);
    let second = app
        .client
        .post(app.url("/api/auth/register"))
        .json(&payload)
        .send()
        .await
        .unwrap();
    assert_eq!(second.status(), 409);
}

#[tokio::test]
async fn login_succeeds_with_correct_password() {
    let app = common::spawn().await;
    let (_token, email) = app.register_user().await;
    let resp = app
        .client
        .post(app.url("/api/auth/login"))
        .json(&serde_json::json!({ "username": email, "password": "password123" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert!(body["token"].as_str().is_some());
}

#[tokio::test]
async fn login_fails_with_wrong_password() {
    let app = common::spawn().await;
    let (_token, email) = app.register_user().await;
    let resp = app
        .client
        .post(app.url("/api/auth/login"))
        .json(&serde_json::json!({ "username": email, "password": "wrongpass" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 401);
}

#[tokio::test]
async fn me_requires_auth() {
    let app = common::spawn().await;
    let resp = app.client.get(app.url("/api/auth/me")).send().await.unwrap();
    assert_eq!(resp.status(), 401);
}

#[tokio::test]
async fn me_returns_current_user() {
    let app = common::spawn().await;
    let (token, email) = app.register_user().await;
    let resp = app
        .client
        .get(app.url("/api/auth/me"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["email"], email);
}
