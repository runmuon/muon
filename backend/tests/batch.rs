mod common;

use serde_json::json;

const CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                         (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[tokio::test]
async fn batch_ingests_all_events() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    let body = json!({ "events": [
        { "project": site, "type": "page_view", "url": "/", "hostname": "b.example.com" },
        { "project": site, "type": "page_view", "url": "/pricing" },
        { "project": site, "type": "custom", "name": "signup_completed", "url": "/signup",
          "properties": { "plan": "pro" } },
        { "project": site, "type": "browser_error", "name": "TypeError",
          "message": "boom", "page": "/signup", "release": "2.0.0" }
    ]});

    let resp = app
        .client
        .post(app.url("/api/track/batch"))
        .header("user-agent", CHROME_UA)
        .json(&body)
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200, "batch failed: {:?}", resp.text().await);
    let out: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(out["processed"], 4);

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let stats: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/stats?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(stats["pageviews"], 2, "two pageviews ingested");

    let errors: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/errors?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(errors["count"], 1, "one browser_error ingested");
}

#[tokio::test]
async fn batch_accepts_bare_array() {
    let app = common::spawn().await;
    let (_token, site) = app.setup_website().await;
    // also accept a bare array (not wrapped in {events:[]})
    let body = json!([
        { "project": site, "type": "page_view", "url": "/a" },
        { "project": site, "type": "page_view", "url": "/b" }
    ]);
    let resp = app
        .client
        .post(app.url("/api/track/batch"))
        .header("user-agent", CHROME_UA)
        .json(&body)
        .send().await.unwrap();
    assert_eq!(resp.status(), 200);
    let out: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(out["processed"], 2);
}

#[tokio::test]
async fn batch_rejects_oversized() {
    let app = common::spawn().await;
    let (_token, site) = app.setup_website().await;
    let events: Vec<serde_json::Value> = (0..1001)
        .map(|i| json!({ "project": site, "type": "page_view", "url": format!("/{i}") }))
        .collect();
    let resp = app
        .client
        .post(app.url("/api/track/batch"))
        .header("user-agent", CHROME_UA)
        .json(&json!({ "events": events }))
        .send().await.unwrap();
    assert_eq!(resp.status(), 400, "batches over 1000 events are rejected");
}

#[tokio::test]
async fn batch_gzip_body_is_decompressed() {
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    let body = json!({ "events": [
        { "project": site, "type": "page_view", "url": "/gz1" },
        { "project": site, "type": "page_view", "url": "/gz2" },
        { "project": site, "type": "page_view", "url": "/gz3" }
    ]});
    let raw = serde_json::to_vec(&body).unwrap();
    let mut enc = GzEncoder::new(Vec::new(), Compression::default());
    enc.write_all(&raw).unwrap();
    let gz = enc.finish().unwrap();

    let resp = app
        .client
        .post(app.url("/api/track/batch"))
        .header("user-agent", CHROME_UA)
        .header("content-type", "application/json")
        .header("content-encoding", "gzip")
        .body(gz)
        .send().await.unwrap();
    assert_eq!(resp.status(), 200, "gzip batch failed: {:?}", resp.text().await);
    let out: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(out["processed"], 3);

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let stats: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/stats?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(stats["pageviews"], 3);
}
