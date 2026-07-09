use chrono::{Duration, Utc};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::Config;

const PAGES: &[(&str, &str)] = &[
    ("/", "Home"),
    ("/pricing", "Pricing"),
    ("/features", "Features"),
    ("/blog", "Blog"),
    ("/blog/launch", "We launched!"),
    ("/signup", "Sign up"),
    ("/docs", "Documentation"),
    ("/contact", "Contact"),
];
const REFERRERS: &[&str] = &[
    "google.com",
    "twitter.com",
    "news.ycombinator.com",
    "producthunt.com",
    "github.com",
];
const COUNTRIES: &[&str] = &["US", "GB", "DE", "FR", "IN", "BR", "CA", "JP", "AU", "NL"];
const BROWSERS: &[&str] = &["Chrome", "Safari", "Firefox", "Edge"];
const OSES: &[&str] = &["Windows", "Mac OS X", "iOS", "Android", "Linux"];
const DEVICES: &[&str] = &["desktop", "mobile", "tablet"];

const ERROR_SAMPLES: &[(&str, &str, &str)] = &[
    ("TypeError", "Cannot read properties of undefined (reading 'id')", "/signup"),
    ("TypeError", "Cannot read properties of null (reading 'value')", "/signup"),
    ("ReferenceError", "analytics is not defined", "/pricing"),
    ("RangeError", "Maximum call stack size exceeded", "/docs"),
];

/// Seed a demo account with ~3 weeks of realistic traffic, custom events,
/// a funnel, goals, and a browser-error spike after a release (so the Error
/// Analytics insight cards have something to surface).
pub async fn run(pool: &PgPool, _config: &Config) -> anyhow::Result<()> {
    let email = "demo@muon.dev";
    let password = "demo12345";

    let user_id: Uuid =
        match crate::auth::create_user_with_workspace(pool, email, password, "Demo User").await {
            Ok((uid, _)) => uid,
            Err(_) => sqlx::query_scalar("SELECT id FROM users WHERE email = $1")
                .bind(email)
                .fetch_one(pool)
                .await?,
        };
    let workspace_id: Uuid = sqlx::query_scalar(
        "SELECT workspace_id FROM workspace_members WHERE user_id = $1 ORDER BY created_at LIMIT 1",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    let project_id: Uuid = sqlx::query_scalar(
        "INSERT INTO projects (workspace_id, name, domain, kind)
         VALUES ($1, 'Acme Marketing', 'acme.example.com', 'web') RETURNING id",
    )
    .bind(workspace_id)
    .fetch_one(pool)
    .await?;
    sqlx::query("INSERT INTO tracking_keys (project_id) VALUES ($1)")
        .bind(project_id)
        .execute(pool)
        .await?;

    let mut rng = StdRng::seed_from_u64(42);
    let days = 21i64;
    let now = Utc::now();

    for d in 0..days {
        let day_start = now - Duration::days(days - 1 - d);
        let base = 30 + (d * 2);
        let sessions_today = base + rng.gen_range(0..25);
        let release = if d >= days * 2 / 3 { "1.8.4" } else { "1.8.3" };

        for _ in 0..sessions_today {
            let hour = rng.gen_range(6..23);
            let minute = rng.gen_range(0..60);
            let ts = day_start
                .date_naive()
                .and_hms_opt(hour, minute, rng.gen_range(0..60))
                .unwrap()
                .and_utc();

            let browser = BROWSERS[rng.gen_range(0..BROWSERS.len())];
            let os = OSES[rng.gen_range(0..OSES.len())];
            let device = DEVICES[rng.gen_range(0..DEVICES.len())];
            let country = COUNTRIES[rng.gen_range(0..COUNTRIES.len())];
            let referrer = if rng.gen_bool(0.6) {
                Some(REFERRERS[rng.gen_range(0..REFERRERS.len())])
            } else {
                None
            };

            let visitor_hash = Uuid::new_v4().simple().to_string();
            let visitor_id: Uuid = sqlx::query_scalar(
                "INSERT INTO visitors (project_id, visitor_hash, first_seen, last_seen)
                 VALUES ($1,$2,$3,$3) RETURNING id",
            )
            .bind(project_id)
            .bind(&visitor_hash)
            .bind(ts)
            .fetch_one(pool)
            .await?;

            let pages_in_session = rng.gen_range(1..6);
            let session_end = ts + Duration::seconds(rng.gen_range(10..600));
            let session_id: Uuid = sqlx::query_scalar(
                "INSERT INTO sessions
                   (project_id, visitor_id, started_at, last_seen_at, referrer_domain,
                    browser, os, device, country, release)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
            )
            .bind(project_id)
            .bind(visitor_id)
            .bind(ts)
            .bind(session_end)
            .bind(referrer)
            .bind(browser)
            .bind(os)
            .bind(device)
            .bind(country)
            .bind(release)
            .fetch_one(pool)
            .await?;

            let mut visited_signup = false;
            for p in 0..pages_in_session {
                let (path, title) = PAGES[rng.gen_range(0..PAGES.len())];
                if path == "/signup" {
                    visited_signup = true;
                }
                let ets = ts + Duration::seconds(p * rng.gen_range(5..90));
                let _ = sqlx::query(
                    "INSERT INTO events
                       (project_id, session_id, visitor_id, event_type, url_path, page_title,
                        referrer_domain, browser, os, device, country, release, created_at)
                     VALUES ($1,$2,$3,'page_view',$4,$5,$6,$7,$8,$9,$10,$11,$12)",
                )
                .bind(project_id)
                .bind(session_id)
                .bind(visitor_id)
                .bind(path)
                .bind(title)
                .bind(referrer)
                .bind(browser)
                .bind(os)
                .bind(device)
                .bind(country)
                .bind(release)
                .bind(ets)
                .execute(pool)
                .await?;
            }

            if visited_signup {
                let started_ts = session_end - Duration::seconds(5);
                insert_custom(pool, project_id, session_id, visitor_id, "signup_started", None,
                    browser, os, device, country, release, started_ts).await?;
                if rng.gen_bool(0.45) {
                    let plan = if rng.gen_bool(0.5) { "pro" } else { "free" };
                    insert_custom(pool, project_id, session_id, visitor_id, "signup_completed",
                        Some(serde_json::json!({ "plan": plan })), browser, os, device, country, release, session_end).await?;
                    if plan == "pro" && rng.gen_bool(0.6) {
                        insert_custom(pool, project_id, session_id, visitor_id, "subscription_started",
                            Some(serde_json::json!({ "plan": "pro" })), browser, os, device, country, release, session_end + Duration::seconds(2)).await?;
                    }
                }
            }

            let err_prob = if release == "1.8.4" && browser == "Safari" && os == "iOS" {
                0.35
            } else {
                0.03
            };
            if rng.gen_bool(err_prob) {
                let (etype, emsg, page) = ERROR_SAMPLES[rng.gen_range(0..ERROR_SAMPLES.len())];
                let fp = crate::tracking::util::error_fingerprint(etype, emsg);
                sqlx::query(
                    "INSERT INTO browser_errors
                       (project_id, session_id, visitor_id, error_type, message,
                        message_fingerprint, page, browser, os, release, created_at)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
                )
                .bind(project_id)
                .bind(session_id)
                .bind(visitor_id)
                .bind(etype)
                .bind(emsg)
                .bind(&fp)
                .bind(page)
                .bind(browser)
                .bind(os)
                .bind(release)
                .bind(session_end)
                .execute(pool)
                .await?;
            }
        }
    }

    let fid: Uuid = sqlx::query_scalar(
        "INSERT INTO funnels (project_id, name) VALUES ($1, 'Signup funnel') RETURNING id",
    )
    .bind(project_id)
    .fetch_one(pool)
    .await?;
    for (i, (name, kind, mv)) in [
        ("Visit signup", "pageview", "/signup"),
        ("Signup started", "event", "signup_started"),
        ("Signup completed", "event", "signup_completed"),
        ("Subscription started", "event", "subscription_started"),
    ]
    .iter()
    .enumerate()
    {
        sqlx::query(
            "INSERT INTO funnel_steps (funnel_id, step_order, name, kind, match_value)
             VALUES ($1,$2,$3,$4::step_kind,$5)",
        )
        .bind(fid)
        .bind(i as i32)
        .bind(name)
        .bind(kind)
        .bind(mv)
        .execute(pool)
        .await?;
    }
    for (name, kind, mv) in [
        ("Signup completed", "event", "signup_completed"),
        ("Pricing viewed", "pageview", "/pricing"),
    ] {
        sqlx::query(
            "INSERT INTO goals (project_id, name, kind, match_value)
             VALUES ($1,$2,$3::step_kind,$4)",
        )
        .bind(project_id)
        .bind(name)
        .bind(kind)
        .bind(mv)
        .execute(pool)
        .await?;
    }

    tracing::info!(%email, %project_id, "seeded demo account");
    println!("\n  Demo login:  demo@muon.dev / demo12345\n  Project:     Acme Marketing ({project_id})\n");
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn insert_custom(
    pool: &PgPool,
    project_id: Uuid,
    session_id: Uuid,
    visitor_id: Uuid,
    name: &str,
    data: Option<serde_json::Value>,
    browser: &str,
    os: &str,
    device: &str,
    country: &str,
    release: &str,
    ts: chrono::DateTime<Utc>,
) -> anyhow::Result<()> {
    let props = data.unwrap_or_else(|| serde_json::json!({}));
    let event_id: Uuid = sqlx::query_scalar(
        "INSERT INTO events
           (project_id, session_id, visitor_id, event_type, event_name, url_path,
            browser, os, device, country, release, properties, created_at)
         VALUES ($1,$2,$3,'custom',$4,'/signup',$5,$6,$7,$8,$9,$10,$11) RETURNING id",
    )
    .bind(project_id)
    .bind(session_id)
    .bind(visitor_id)
    .bind(name)
    .bind(browser)
    .bind(os)
    .bind(device)
    .bind(country)
    .bind(release)
    .bind(&props)
    .bind(ts)
    .fetch_one(pool)
    .await?;
    if let serde_json::Value::Object(map) = &props {
        for (k, v) in map {
            if let serde_json::Value::String(s) = v {
                let _ = sqlx::query(
                    "INSERT INTO event_properties (event_id, key, string_value) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
                )
                .bind(event_id).bind(k).bind(s).execute(pool).await;
            }
        }
    }
    Ok(())
}
