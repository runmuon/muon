use std::collections::HashMap;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

/// Summary of a best-effort Umami import.
#[derive(Debug, Default)]
pub struct ImportReport {
    pub websites: u64,
    pub sessions: u64,
    pub events: u64,
}

/// Best-effort import from an existing Umami (v2/v3) PostgreSQL database.
///
/// Maps Umami `website` → Muon `project`, `session` → Muon `visitor` + `session`,
/// and `website_event` → Muon `events` (event_type 1 → page_view, 2 → custom),
/// pulling `event_data` into event properties. New ids are generated; a lookup
/// map bridges the two id spaces.
pub async fn import_umami(pool: &PgPool, umami_url: &str) -> anyhow::Result<ImportReport> {
    let src = crate::db::connect(umami_url).await?;
    let mut report = ImportReport::default();

    // Target workspace: reuse the first existing one, else create an import user + workspace.
    let workspace_id = target_workspace(pool).await?;

    // --- websites -> projects ---
    let websites =
        sqlx::query_as::<_, (Uuid, String, Option<String>, Option<DateTime<Utc>>)>(
            "SELECT website_id, name, domain, created_at FROM website
             WHERE deleted_at IS NULL",
        )
        .fetch_all(&src)
        .await?;

    let mut website_map: HashMap<Uuid, Uuid> = HashMap::new();
    for (wid, name, domain, created) in websites {
        let pid: Uuid = sqlx::query_scalar(
            "INSERT INTO projects (workspace_id, name, domain, kind, created_at)
             VALUES ($1,$2,$3,'web',COALESCE($4, now())) RETURNING id",
        )
        .bind(workspace_id)
        .bind(&name)
        .bind(&domain)
        .bind(created)
        .fetch_one(pool)
        .await?;
        sqlx::query("INSERT INTO tracking_keys (project_id) VALUES ($1)")
            .bind(pid)
            .execute(pool)
            .await?;
        website_map.insert(wid, pid);
        report.websites += 1;
    }

    // --- sessions -> visitors + sessions ---
    // session_id -> (muon_session_id, muon_visitor_id, project_id)
    let mut session_map: HashMap<Uuid, (Uuid, Uuid, Uuid)> = HashMap::new();
    let sessions = sqlx::query_as::<
        _,
        (
            Uuid,           // session_id
            Uuid,           // website_id
            Option<String>, // browser
            Option<String>, // os
            Option<String>, // device
            Option<String>, // screen
            Option<String>, // language
            Option<String>, // country
            Option<String>, // distinct_id
            Option<DateTime<Utc>>,
        ),
    >(
        "SELECT session_id, website_id, browser, os, device, screen, language, country,
                distinct_id, created_at FROM session",
    )
    .fetch_all(&src)
    .await?;

    for (sid, wid, browser, os, device, screen, language, country, distinct, created) in sessions {
        let Some(&project_id) = website_map.get(&wid) else {
            continue;
        };
        let ts = created.unwrap_or_else(Utc::now);
        let vhash = format!("umami:{sid}");
        let visitor_id: Uuid = sqlx::query_scalar(
            "INSERT INTO visitors (project_id, visitor_hash, external_id, first_seen, last_seen)
             VALUES ($1,$2,$3,$4,$4)
             ON CONFLICT (project_id, visitor_hash) DO UPDATE SET last_seen = EXCLUDED.last_seen
             RETURNING id",
        )
        .bind(project_id)
        .bind(&vhash)
        .bind(&distinct)
        .bind(ts)
        .fetch_one(pool)
        .await?;

        let muon_sid: Uuid = sqlx::query_scalar(
            "INSERT INTO sessions
               (project_id, visitor_id, started_at, last_seen_at, browser, os, device,
                screen, language, country)
             VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
        )
        .bind(project_id)
        .bind(visitor_id)
        .bind(ts)
        .bind(&browser)
        .bind(&os)
        .bind(&device)
        .bind(&screen)
        .bind(&language)
        .bind(&country)
        .fetch_one(pool)
        .await?;

        session_map.insert(sid, (muon_sid, visitor_id, project_id));
        report.sessions += 1;
    }

    // --- event_data -> properties per event_id ---
    let mut event_props: HashMap<Uuid, serde_json::Map<String, serde_json::Value>> = HashMap::new();
    let data_rows = sqlx::query_as::<_, (Uuid, String, Option<String>, Option<f64>)>(
        "SELECT website_event_id, data_key, string_value, number_value FROM event_data",
    )
    .fetch_all(&src)
    .await
    .unwrap_or_default();
    for (eid, key, sv, nv) in data_rows {
        let entry = event_props.entry(eid).or_default();
        if let Some(s) = sv {
            entry.insert(key, serde_json::Value::String(s));
        } else if let Some(n) = nv {
            if let Some(num) = serde_json::Number::from_f64(n) {
                entry.insert(key, serde_json::Value::Number(num));
            }
        }
    }

    // --- website_event -> events ---
    let events = sqlx::query_as::<
        _,
        (
            Uuid,           // event_id
            Uuid,           // session_id
            Option<DateTime<Utc>>,
            String,         // url_path
            Option<String>, // url_query
            Option<String>, // referrer_domain
            Option<String>, // page_title
            Option<String>, // hostname
            i32,            // event_type
            Option<String>, // event_name
            Option<String>, // utm_source
            Option<String>, // utm_medium
            Option<String>, // utm_campaign
        ),
    >(
        "SELECT event_id, session_id, created_at, url_path, url_query, referrer_domain,
                page_title, hostname, event_type, event_name, utm_source, utm_medium, utm_campaign
         FROM website_event",
    )
    .fetch_all(&src)
    .await?;

    for (eid, sid, created, url_path, url_query, referrer_domain, page_title, hostname, etype, ename, us, um, uc) in events {
        let Some(&(muon_sid, visitor_id, project_id)) = session_map.get(&sid) else {
            continue;
        };
        let event_type = if etype == 2 { "custom" } else { "page_view" };
        let props = event_props
            .get(&eid)
            .map(|m| serde_json::Value::Object(m.clone()))
            .unwrap_or_else(|| serde_json::json!({}));
        sqlx::query(
            "INSERT INTO events
               (project_id, session_id, visitor_id, event_type, event_name, url_path, url_query,
                page_title, hostname, referrer_domain, utm_source, utm_medium, utm_campaign,
                properties, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15, now()))",
        )
        .bind(project_id)
        .bind(muon_sid)
        .bind(visitor_id)
        .bind(event_type)
        .bind(&ename)
        .bind(&url_path)
        .bind(&url_query)
        .bind(&page_title)
        .bind(&hostname)
        .bind(&referrer_domain)
        .bind(&us)
        .bind(&um)
        .bind(&uc)
        .bind(&props)
        .bind(created)
        .execute(pool)
        .await?;
        report.events += 1;
    }

    tracing::info!(?report, "umami import finished");
    println!(
        "\n  Imported from Umami:\n    websites: {}\n    sessions: {}\n    events:   {}\n",
        report.websites, report.sessions, report.events
    );
    Ok(report)
}

/// Reuse the first workspace, or bootstrap an import user + workspace.
async fn target_workspace(pool: &PgPool) -> anyhow::Result<Uuid> {
    if let Some((ws,)) =
        sqlx::query_as::<_, (Uuid,)>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1")
            .fetch_optional(pool)
            .await?
    {
        return Ok(ws);
    }
    let (_uid, ws) =
        crate::auth::create_user_with_workspace(pool, "import@muon.local", "changeme123", "Import")
            .await
            .map_err(|e| anyhow::anyhow!("failed to bootstrap import user: {e}"))?;
    Ok(ws)
}
