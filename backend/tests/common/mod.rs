use std::net::SocketAddr;

use muon::{app, config::Config, db, AppState};
use sqlx::PgPool;
use uuid::Uuid;

pub fn test_db_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://muon:muon@localhost:55433/muon_test".to_string())
}

pub struct TestApp {
    pub addr: SocketAddr,
    pub client: reqwest::Client,
    pub pool: PgPool,
}

impl TestApp {
    pub fn url(&self, path: &str) -> String {
        format!("http://{}{}", self.addr, path)
    }

    /// Register a user and create a website, returning (token, website_id).
    pub async fn setup_website(&self) -> (String, uuid::Uuid) {
        let (token, _) = self.register_user().await;
        let resp = self
            .client
            .post(self.url("/api/websites"))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "name": "Test Site", "domain": "test.example.com" }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), 200, "create website: {:?}", resp.text().await);
        let body: serde_json::Value = resp.json().await.unwrap();
        let id = uuid::Uuid::parse_str(body["id"].as_str().unwrap()).unwrap();
        (token, id)
    }

    /// Send an Umami-format /api/send payload with a given UA. Returns the JSON body.
    pub async fn send_umami(&self, body: serde_json::Value, ua: &str) -> serde_json::Value {
        let resp = self
            .client
            .post(self.url("/api/send"))
            .header("user-agent", ua)
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), 200, "send failed");
        resp.json().await.unwrap()
    }

    /// Register a fresh random user and return (token, email).
    pub async fn register_user(&self) -> (String, String) {
        let email = format!("user-{}@example.com", Uuid::new_v4().simple());
        let resp = self
            .client
            .post(self.url("/api/auth/register"))
            .json(&serde_json::json!({ "email": email, "password": "password123" }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), 200, "register failed: {:?}", resp.text().await);
        let body: serde_json::Value = resp.json().await.unwrap();
        let token = body["token"].as_str().unwrap().to_string();
        (token, email)
    }
}

pub async fn spawn() -> TestApp {
    let url = test_db_url();
    let pool = db::connect(&url).await.expect("connect test db");
    db::migrate(&pool).await.expect("migrate test db");
    let config = Config::for_test(&url);
    let state = AppState::new(pool.clone(), config);
    let router = app(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });

    TestApp {
        addr,
        client: reqwest::Client::new(),
        pool,
    }
}
