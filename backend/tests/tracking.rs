mod common;

use serde_json::json;

const CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                         (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const SAFARI_IOS_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) \
                             AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[tokio::test]
async fn umami_send_pageview_is_ingested() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    let body = app
        .send_umami(
            json!({ "type": "event", "payload": {
                "website": site, "url": "/pricing", "title": "Pricing",
                "referrer": "https://www.google.com/", "hostname": "test.example.com",
                "screen": "1920x1080", "language": "en-US"
            }}),
            CHROME_UA,
        )
        .await;
    assert!(body["cache"].as_str().is_some(), "returns cache token");
    assert!(body["sessionId"].as_str().is_some());

    // stats should now report one pageview / visitor / visit
    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let stats: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/stats?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(stats["pageviews"], 1);
    assert_eq!(stats["visitors"], 1);
    assert_eq!(stats["visits"], 1);
    assert!(stats["comparison"].is_object(), "stats include comparison");
}

#[tokio::test]
async fn unknown_website_returns_bad_request() {
    let app = common::spawn().await;
    let resp = app
        .client
        .post(app.url("/api/send"))
        .header("user-agent", CHROME_UA)
        .json(&json!({ "type": "event", "payload": { "website": uuid::Uuid::new_v4(), "url": "/" }}))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 400);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["error"], "Website not found.");
}

#[tokio::test]
async fn bot_user_agent_is_rejected_softly() {
    let app = common::spawn().await;
    let (_t, site) = app.setup_website().await;
    let body = app
        .send_umami(
            json!({ "type": "event", "payload": { "website": site, "url": "/" }}),
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        )
        .await;
    assert_eq!(body["beep"], "boop");
    assert!(body["cache"].is_null());
}

#[tokio::test]
async fn custom_event_shows_in_metrics_and_events() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;
    app.send_umami(
        json!({ "type": "event", "payload": {
            "website": site, "url": "/signup", "name": "signup_completed",
            "data": { "plan": "pro" }
        }}),
        CHROME_UA,
    )
    .await;

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;

    let metrics: serde_json::Value = app
        .client
        .get(app.url(&format!(
            "/api/websites/{site}/metrics?type=event&startAt={start}&endAt={end}"
        )))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let arr = metrics.as_array().unwrap();
    assert!(arr.iter().any(|m| m["x"] == "signup_completed" && m["y"] == 1));

    let events: serde_json::Value = app
        .client
        .get(app.url(&format!(
            "/api/websites/{site}/events?startAt={start}&endAt={end}"
        )))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(events["count"], 1);
    assert_eq!(events["data"][0]["eventName"], "signup_completed");
    assert_eq!(events["data"][0]["properties"]["plan"], "pro");
}

#[tokio::test]
async fn distinct_user_agents_are_distinct_visitors() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/"}}), CHROME_UA).await;
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/"}}), SAFARI_IOS_UA).await;

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let stats: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/stats?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(stats["pageviews"], 2);
    assert_eq!(stats["visitors"], 2);
}

#[tokio::test]
async fn muon_track_browser_error_shows_in_errors() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    app.client
        .post(app.url("/api/track"))
        .header("user-agent", SAFARI_IOS_UA)
        .json(&json!({
            "project": site, "type": "browser_error", "name": "TypeError",
            "message": "Cannot read properties of undefined (reading 'x')",
            "page": "/signup", "release": "1.8.4"
        }))
        .send().await.unwrap();

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let errors: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/errors?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(errors["count"], 1);
    assert_eq!(errors["data"][0]["errorType"], "TypeError");
    assert_eq!(errors["data"][0]["count"], 1);
}

#[tokio::test]
async fn pageviews_timeseries_returns_series() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/a"}}), CHROME_UA).await;

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let ts: serde_json::Value = app
        .client
        .get(app.url(&format!(
            "/api/websites/{site}/pageviews?startAt={start}&endAt={end}&unit=hour&timezone=UTC"
        )))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    assert!(ts["pageviews"].is_array());
    assert!(ts["sessions"].is_array());
    let total: i64 = ts["pageviews"].as_array().unwrap().iter().map(|p| p["y"].as_i64().unwrap()).sum();
    assert_eq!(total, 1);
}

#[tokio::test]
async fn funnel_report_computes_sequential_conversion() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    // one session goes /signup -> signup_completed; a second only visits /signup
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/signup"}}), CHROME_UA).await;
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/signup","name":"signup_completed"}}), CHROME_UA).await;
    app.send_umami(json!({"type":"event","payload":{"website":site,"url":"/signup"}}), SAFARI_IOS_UA).await;

    let funnel: serde_json::Value = app
        .client
        .post(app.url(&format!("/api/websites/{site}/funnels")))
        .bearer_auth(&token)
        .json(&json!({ "name": "Signup", "steps": [
            { "name": "Visit signup", "kind": "pageview", "matchValue": "/signup" },
            { "name": "Complete", "kind": "event", "matchValue": "signup_completed" }
        ]}))
        .send().await.unwrap().json().await.unwrap();
    let fid = funnel["id"].as_str().unwrap();

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let report: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/funnels/{fid}/report?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send().await.unwrap().json().await.unwrap();
    let steps = report["steps"].as_array().unwrap();
    assert_eq!(steps[0]["visitors"], 2, "both sessions hit /signup");
    assert_eq!(steps[1]["visitors"], 1, "only one completed signup");
    assert_eq!(steps[1]["conversionRate"], 50.0);
}

#[tokio::test]
async fn config_and_heartbeat_are_public() {
    let app = common::spawn().await;
    let hb: serde_json::Value = app.client.get(app.url("/api/heartbeat")).send().await.unwrap().json().await.unwrap();
    assert_eq!(hb["ok"], true);
    let cfg: serde_json::Value = app.client.get(app.url("/api/config")).send().await.unwrap().json().await.unwrap();
    assert_eq!(cfg["product"], "muon");
}

// Browser trackers send the JSON body as `text/plain` (sendBeacon can only issue
// CORS-safelisted "simple requests"; application/json would force a preflight
// that beacon can't do → cross-origin events silently lost). The ingest
// endpoints must accept the JSON regardless of Content-Type.
#[tokio::test]
async fn ingest_accepts_text_plain_body() {
    let app = common::spawn().await;
    let (token, site) = app.setup_website().await;

    // /api/track with an explicit text/plain content type
    let resp = app
        .client
        .post(app.url("/api/track"))
        .header("user-agent", CHROME_UA)
        .header("content-type", "text/plain;charset=UTF-8")
        .body(json!({ "project": site, "type": "page_view", "url": "/beacon" }).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200, "text/plain body must be accepted on /api/track");

    // /api/send (Umami-compat) the same way
    let resp = app
        .client
        .post(app.url("/api/send"))
        .header("user-agent", CHROME_UA)
        .header("content-type", "text/plain")
        .body(
            json!({ "type": "event", "payload": { "website": site, "url": "/beacon2" } })
                .to_string(),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200, "text/plain body must be accepted on /api/send");

    let start = now_ms() - 3_600_000;
    let end = now_ms() + 3_600_000;
    let stats: serde_json::Value = app
        .client
        .get(app.url(&format!("/api/websites/{site}/stats?startAt={start}&endAt={end}")))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(stats["pageviews"], 2, "both text/plain beacons were ingested");
}
