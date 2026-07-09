mod common;

use sqlx::PgPool;
use uuid::Uuid;

/// Create Umami-shaped source tables (only the columns the importer reads) and
/// populate one website, one session, and two events (a pageview + a custom
/// event with event_data). We point the importer at the same test database.
async fn setup_umami_source(pool: &PgPool) -> (Uuid, Uuid, Uuid, Uuid) {
    for stmt in [
        "DROP TABLE IF EXISTS event_data",
        "DROP TABLE IF EXISTS website_event",
        "DROP TABLE IF EXISTS session",
        "DROP TABLE IF EXISTS website",
        "CREATE TABLE website (website_id uuid primary key, name text, domain text,
            created_at timestamptz default now(), deleted_at timestamptz)",
        "CREATE TABLE session (session_id uuid primary key, website_id uuid, browser text,
            os text, device text, screen text, language text, country text,
            distinct_id text, created_at timestamptz default now())",
        "CREATE TABLE website_event (event_id uuid primary key, website_id uuid, session_id uuid,
            visit_id uuid, created_at timestamptz default now(), url_path text, url_query text,
            referrer_domain text, page_title text, hostname text, event_type int default 1,
            event_name text, utm_source text, utm_medium text, utm_campaign text)",
        "CREATE TABLE event_data (event_data_id uuid primary key default gen_random_uuid(),
            website_id uuid, website_event_id uuid, data_key text, string_value text,
            number_value double precision)",
    ] {
        sqlx::query(stmt).execute(pool).await.unwrap();
    }

    let wid = Uuid::new_v4();
    let sid = Uuid::new_v4();
    let ev_pv = Uuid::new_v4();
    let ev_custom = Uuid::new_v4();

    sqlx::query("INSERT INTO website (website_id, name, domain) VALUES ($1,'Imported Site','old.example.com')")
        .bind(wid).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO session (session_id, website_id, browser, os, device, country) VALUES ($1,$2,'Chrome','Windows','desktop','US')")
        .bind(sid).bind(wid).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO website_event (event_id, website_id, session_id, visit_id, url_path, page_title, event_type) VALUES ($1,$2,$3,$4,'/home','Home',1)")
        .bind(ev_pv).bind(wid).bind(sid).bind(Uuid::new_v4()).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO website_event (event_id, website_id, session_id, visit_id, url_path, event_type, event_name) VALUES ($1,$2,$3,$4,'/signup',2,'signup_completed')")
        .bind(ev_custom).bind(wid).bind(sid).bind(Uuid::new_v4()).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO event_data (website_id, website_event_id, data_key, string_value) VALUES ($1,$2,'plan','pro')")
        .bind(wid).bind(ev_custom).execute(pool).await.unwrap();

    (wid, sid, ev_pv, ev_custom)
}

#[tokio::test]
async fn imports_websites_sessions_and_events_from_umami() {
    let url = common::test_db_url();
    let pool = muon::db::connect(&url).await.unwrap();
    muon::db::migrate(&pool).await.unwrap();

    // ensure a target workspace exists
    let _ = muon::auth::create_user_with_workspace(
        &pool,
        &format!("importtarget-{}@example.com", Uuid::new_v4().simple()),
        "password123",
        "Target",
    )
    .await
    .unwrap();

    setup_umami_source(&pool).await;

    let report = muon::import::import_umami(&pool, &url).await.unwrap();
    assert_eq!(report.websites, 1);
    assert_eq!(report.sessions, 1);
    assert_eq!(report.events, 2);

    // the custom event's properties should carry the imported event_data
    let props: serde_json::Value = sqlx::query_scalar(
        "SELECT properties FROM events WHERE event_type = 'custom' AND event_name = 'signup_completed'
         ORDER BY created_at DESC LIMIT 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(props["plan"], "pro");
}
