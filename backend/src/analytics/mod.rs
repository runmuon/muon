use axum::extract::{Path, Query, State};
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Postgres, QueryBuilder};
use std::collections::HashMap;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::AppResult;
use crate::projects::authorize_project;
use crate::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/websites/:id/stats", get(stats))
        .route("/websites/:id/pageviews", get(pageviews))
        .route("/websites/:id/metrics", get(metrics))
        .route("/websites/:id/events", get(events))
        .route("/websites/:id/overview", get(overview))
        .route("/websites/:id/errors", get(errors_top))
        .route("/websites/:id/errors/timeseries", get(errors_timeseries))
        .route("/websites/:id/errors/insights", get(errors_insights))
}

// ---------------------------------------------------------------------------
// Shared query params: date range + filters
// ---------------------------------------------------------------------------

#[derive(Deserialize, Default, Clone)]
pub struct RangeParams {
    #[serde(rename = "startAt")]
    start_at: Option<i64>, // epoch ms
    #[serde(rename = "endAt")]
    end_at: Option<i64>,
    unit: Option<String>,
    timezone: Option<String>,
    // filters
    url: Option<String>,
    path: Option<String>,
    referrer: Option<String>,
    browser: Option<String>,
    os: Option<String>,
    device: Option<String>,
    country: Option<String>,
    event: Option<String>,
    release: Option<String>,
    // metrics
    r#type: Option<String>,
    limit: Option<i64>,
    // events paging
    page: Option<i64>,
    #[serde(rename = "pageSize")]
    page_size: Option<i64>,
}

struct Range {
    start: DateTime<Utc>,
    end: DateTime<Utc>,
}

impl RangeParams {
    fn range(&self) -> Range {
        let end = self
            .end_at
            .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
            .unwrap_or_else(Utc::now);
        let start = self
            .start_at
            .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
            .unwrap_or_else(|| end - Duration::hours(24));
        Range { start, end }
    }

    fn unit(&self) -> &str {
        match self.unit.as_deref() {
            Some("minute") => "minute",
            Some("hour") => "hour",
            Some("month") => "month",
            Some("year") => "year",
            _ => "day",
        }
    }

    fn tz(&self) -> String {
        self.timezone.clone().unwrap_or_else(|| "UTC".to_string())
    }

    /// Push shared WHERE filters (project + time + optional dims) onto a builder.
    fn push_filters<'a>(&'a self, qb: &mut QueryBuilder<'a, Postgres>, project: Uuid, r: &'a Range) {
        qb.push(" WHERE e.project_id = ");
        qb.push_bind(project);
        qb.push(" AND e.created_at >= ");
        qb.push_bind(r.start);
        qb.push(" AND e.created_at < ");
        qb.push_bind(r.end);
        let path = self.path.as_ref().or(self.url.as_ref());
        if let Some(v) = path {
            qb.push(" AND e.url_path = ").push_bind(v);
        }
        if let Some(v) = &self.referrer {
            qb.push(" AND e.referrer_domain = ").push_bind(v);
        }
        if let Some(v) = &self.browser {
            qb.push(" AND e.browser = ").push_bind(v);
        }
        if let Some(v) = &self.os {
            qb.push(" AND e.os = ").push_bind(v);
        }
        if let Some(v) = &self.device {
            qb.push(" AND e.device = ").push_bind(v);
        }
        if let Some(v) = &self.country {
            qb.push(" AND e.country = ").push_bind(v);
        }
        if let Some(v) = &self.event {
            qb.push(" AND e.event_name = ").push_bind(v);
        }
        if let Some(v) = &self.release {
            qb.push(" AND e.release = ").push_bind(v);
        }
    }
}

// ---------------------------------------------------------------------------
// /stats
// ---------------------------------------------------------------------------

async fn stats_for(
    state: &AppState,
    project: Uuid,
    params: &RangeParams,
    r: &Range,
) -> AppResult<Value> {
    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT
           count(*) FILTER (WHERE e.event_type = 'page_view') AS pageviews,
           count(DISTINCT e.visitor_id) AS visitors,
           count(DISTINCT e.session_id) AS visits",
    );
    qb.push(" FROM events e");
    params.push_filters(&mut qb, project, r);
    let row = qb
        .build_query_as::<(i64, i64, i64)>()
        .fetch_one(&state.pool)
        .await?;
    let (pageviews, visitors, visits) = row;

    // bounces: sessions with a single pageview in range
    let mut bq: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT count(*) FROM (SELECT e.session_id FROM events e",
    );
    params.push_filters(&mut bq, project, r);
    bq.push(" AND e.event_type = 'page_view' GROUP BY e.session_id HAVING count(*) = 1) s");
    let bounces: i64 = bq.build_query_scalar().fetch_one(&state.pool).await?;

    // totaltime: sum of session durations (seconds) for sessions active in range
    let totaltime: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (last_seen_at - started_at)))::bigint, 0)
         FROM sessions
         WHERE project_id = $1 AND started_at >= $2 AND started_at < $3",
    )
    .bind(project)
    .bind(r.start)
    .bind(r.end)
    .fetch_one(&state.pool)
    .await?;

    Ok(json!({
        "pageviews": pageviews,
        "visitors": visitors,
        "visits": visits,
        "bounces": bounces,
        "totaltime": totaltime,
    }))
}

async fn stats(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let current = stats_for(&state, id, &params, &r).await?;

    // previous equal-length window for comparison
    let len = r.end - r.start;
    let prev = Range {
        start: r.start - len,
        end: r.start,
    };
    let comparison = stats_for(&state, id, &params, &prev).await?;

    let mut out = current;
    out.as_object_mut()
        .unwrap()
        .insert("comparison".into(), comparison);
    Ok(Json(out))
}

// ---------------------------------------------------------------------------
// /pageviews (timeseries)
// ---------------------------------------------------------------------------

async fn series(
    state: &AppState,
    project: Uuid,
    params: &RangeParams,
    r: &Range,
    distinct_sessions: bool,
    pageview_only: bool,
) -> AppResult<Vec<Value>> {
    let unit = params.unit();
    let tz = params.tz();
    let value_expr = if distinct_sessions {
        "count(DISTINCT e.session_id)"
    } else {
        "count(*)"
    };
    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new("SELECT to_char(date_trunc(");
    qb.push_bind(unit.to_string());
    qb.push(", e.created_at AT TIME ZONE ");
    qb.push_bind(tz.clone());
    qb.push("), 'YYYY-MM-DD\"T\"HH24:MI:SS') AS x, ");
    qb.push(value_expr);
    qb.push(" AS y FROM events e");
    params.push_filters(&mut qb, project, r);
    if pageview_only {
        qb.push(" AND e.event_type = 'page_view'");
    }
    qb.push(" GROUP BY 1 ORDER BY 1");
    let rows = qb
        .build_query_as::<(String, i64)>()
        .fetch_all(&state.pool)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(x, y)| json!({ "x": x, "y": y }))
        .collect())
}

async fn pageviews(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let pv = series(&state, id, &params, &r, false, true).await?;
    let sess = series(&state, id, &params, &r, true, false).await?;
    Ok(Json(json!({ "pageviews": pv, "sessions": sess })))
}

// ---------------------------------------------------------------------------
// /metrics?type=
// ---------------------------------------------------------------------------

fn metric_column(t: &str) -> Option<&'static str> {
    Some(match t {
        "url" | "path" => "e.url_path",
        "referrer" => "e.referrer_domain",
        "browser" => "e.browser",
        "os" => "e.os",
        "device" => "e.device",
        "country" => "e.country",
        "language" => "e.language",
        "title" => "e.page_title",
        "event" => "e.event_name",
        "release" => "e.release",
        _ => return None,
    })
}

async fn metrics(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let t = params.r#type.clone().unwrap_or_else(|| "url".into());
    let col = match metric_column(&t) {
        Some(c) => c,
        None => return Ok(Json(json!([]))),
    };
    let r = params.range();
    let limit = params.limit.unwrap_or(50).clamp(1, 500);

    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new("SELECT ");
    qb.push(col);
    qb.push(" AS x, count(*) AS y FROM events e");
    params.push_filters(&mut qb, id, &r);
    if t == "event" {
        qb.push(" AND e.event_type = 'custom'");
    } else {
        qb.push(" AND e.event_type = 'page_view'");
    }
    qb.push(" AND ").push(col).push(" IS NOT NULL");
    qb.push(" GROUP BY 1 ORDER BY 2 DESC LIMIT ");
    qb.push_bind(limit);

    let rows = qb
        .build_query_as::<(Option<String>, i64)>()
        .fetch_all(&state.pool)
        .await?;
    let out: Vec<Value> = rows
        .into_iter()
        .filter_map(|(x, y)| x.map(|x| json!({ "x": x, "y": y })))
        .collect();
    Ok(Json(json!(out)))
}

// ---------------------------------------------------------------------------
// /events (paged raw list of custom events)
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow, serde::Serialize)]
struct EventRow {
    id: Uuid,
    #[serde(rename = "eventName")]
    event_name: Option<String>,
    #[serde(rename = "urlPath")]
    url_path: Option<String>,
    browser: Option<String>,
    os: Option<String>,
    device: Option<String>,
    country: Option<String>,
    properties: Value,
    #[serde(rename = "createdAt")]
    created_at: DateTime<Utc>,
}

async fn events(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let page = params.page.unwrap_or(1).max(1);
    let page_size = params.page_size.unwrap_or(50).clamp(1, 200);
    let offset = (page - 1) * page_size;

    let mut cq: QueryBuilder<Postgres> =
        QueryBuilder::new("SELECT count(*) FROM events e");
    params.push_filters(&mut cq, id, &r);
    cq.push(" AND e.event_type = 'custom'");
    let count: i64 = cq.build_query_scalar().fetch_one(&state.pool).await?;

    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT e.id, e.event_name, e.url_path, e.browser, e.os, e.device, e.country,
                e.properties, e.created_at FROM events e",
    );
    params.push_filters(&mut qb, id, &r);
    qb.push(" AND e.event_type = 'custom' ORDER BY e.created_at DESC LIMIT ");
    qb.push_bind(page_size);
    qb.push(" OFFSET ");
    qb.push_bind(offset);
    let rows = qb.build_query_as::<EventRow>().fetch_all(&state.pool).await?;

    Ok(Json(json!({
        "data": rows,
        "count": count,
        "page": page,
        "pageSize": page_size,
    })))
}

// ---------------------------------------------------------------------------
// /overview — convenience bundle for the dashboard home
// ---------------------------------------------------------------------------

async fn top(
    state: &AppState,
    project: Uuid,
    params: &RangeParams,
    r: &Range,
    col: &str,
    custom: bool,
    limit: i64,
) -> AppResult<Vec<Value>> {
    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new("SELECT ");
    qb.push(col);
    qb.push(" AS x, count(*) AS y FROM events e");
    params.push_filters(&mut qb, project, r);
    qb.push(if custom {
        " AND e.event_type = 'custom'"
    } else {
        " AND e.event_type = 'page_view'"
    });
    qb.push(" AND ").push(col).push(" IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT ");
    qb.push_bind(limit);
    let rows = qb
        .build_query_as::<(Option<String>, i64)>()
        .fetch_all(&state.pool)
        .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(x, y)| x.map(|x| json!({ "x": x, "y": y })))
        .collect())
}

async fn overview(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let len = r.end - r.start;
    let prev = Range { start: r.start - len, end: r.start };

    let current = stats_for(&state, id, &params, &r).await?;
    let comparison = stats_for(&state, id, &params, &prev).await?;
    let timeseries = json!({
        "pageviews": series(&state, id, &params, &r, false, true).await?,
        "sessions": series(&state, id, &params, &r, true, false).await?,
    });

    let recent_errors: Vec<Value> = sqlx::query_as::<_, (String, String, i64, DateTime<Utc>)>(
        "SELECT error_type, message, count(*)::bigint, max(created_at)
         FROM browser_errors
         WHERE project_id = $1 AND created_at >= $2 AND created_at < $3
         GROUP BY message_fingerprint, error_type, message
         ORDER BY 3 DESC LIMIT 5",
    )
    .bind(id)
    .bind(r.start)
    .bind(r.end)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .map(|(t, m, c, last)| json!({ "errorType": t, "message": m, "count": c, "lastSeen": last }))
    .collect();

    Ok(Json(json!({
        "stats": current,
        "comparison": comparison,
        "timeseries": timeseries,
        "pages": top(&state, id, &params, &r, "e.url_path", false, 10).await?,
        "referrers": top(&state, id, &params, &r, "e.referrer_domain", false, 10).await?,
        "countries": top(&state, id, &params, &r, "e.country", false, 10).await?,
        "browsers": top(&state, id, &params, &r, "e.browser", false, 10).await?,
        "devices": top(&state, id, &params, &r, "e.device", false, 10).await?,
        "os": top(&state, id, &params, &r, "e.os", false, 10).await?,
        "events": top(&state, id, &params, &r, "e.event_name", true, 10).await?,
        "recentErrors": recent_errors,
    })))
}

// ---------------------------------------------------------------------------
// Error analytics (muon-native)
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow, serde::Serialize)]
struct ErrorGroup {
    fingerprint: String,
    #[serde(rename = "errorType")]
    error_type: String,
    message: String,
    count: i64,
    sessions: i64,
    #[serde(rename = "firstSeen")]
    first_seen: DateTime<Utc>,
    #[serde(rename = "lastSeen")]
    last_seen: DateTime<Utc>,
}

async fn errors_top(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let limit = params.limit.unwrap_or(50).clamp(1, 500);

    let mut qb: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT message_fingerprint AS fingerprint,
                (array_agg(error_type ORDER BY created_at DESC))[1] AS error_type,
                (array_agg(message ORDER BY created_at DESC))[1] AS message,
                count(*)::bigint AS count,
                count(DISTINCT session_id)::bigint AS sessions,
                min(created_at) AS first_seen,
                max(created_at) AS last_seen
         FROM browser_errors be WHERE be.project_id = ",
    );
    qb.push_bind(id);
    qb.push(" AND be.created_at >= ").push_bind(r.start);
    qb.push(" AND be.created_at < ").push_bind(r.end);
    if let Some(v) = &params.release {
        qb.push(" AND be.release = ").push_bind(v);
    }
    if let Some(v) = &params.browser {
        qb.push(" AND be.browser = ").push_bind(v);
    }
    if let Some(v) = &params.os {
        qb.push(" AND be.os = ").push_bind(v);
    }
    if let Some(v) = params.path.as_ref().or(params.url.as_ref()) {
        qb.push(" AND be.page = ").push_bind(v);
    }
    qb.push(" GROUP BY message_fingerprint ORDER BY count DESC LIMIT ");
    qb.push_bind(limit);
    let groups = qb.build_query_as::<ErrorGroup>().fetch_all(&state.pool).await?;

    let total: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM browser_errors WHERE project_id = $1 AND created_at >= $2 AND created_at < $3",
    )
    .bind(id).bind(r.start).bind(r.end)
    .fetch_one(&state.pool).await?;

    // breakdown lists
    let browsers = error_breakdown(&state, id, &r, "browser").await?;
    let oses = error_breakdown(&state, id, &r, "os").await?;
    let releases = error_breakdown(&state, id, &r, "release").await?;
    let pages = error_breakdown(&state, id, &r, "page").await?;
    let to_xy = |v: Vec<(Option<String>, i64)>| -> Vec<Value> {
        v.into_iter().filter_map(|(x, y)| x.map(|x| json!({"x": x, "y": y}))).collect()
    };

    Ok(Json(json!({
        "data": groups,
        "count": total,
        "browsers": to_xy(browsers),
        "os": to_xy(oses),
        "releases": to_xy(releases),
        "pages": to_xy(pages),
    })))
}

async fn error_breakdown(
    state: &AppState,
    project: Uuid,
    r: &Range,
    col: &str,
) -> AppResult<Vec<(Option<String>, i64)>> {
    let rows = sqlx::query_as::<_, (Option<String>, i64)>(&format!(
        "SELECT {col}, count(*)::bigint FROM browser_errors
         WHERE project_id = $1 AND created_at >= $2 AND created_at < $3
         GROUP BY 1 ORDER BY 2 DESC LIMIT 10"
    ))
    .bind(project)
    .bind(r.start)
    .bind(r.end)
    .fetch_all(&state.pool)
    .await?;
    Ok(rows)
}

async fn errors_timeseries(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();
    let rows = sqlx::query_as::<_, (String, i64)>(&format!(
        "SELECT to_char(date_trunc($1, created_at AT TIME ZONE $2), 'YYYY-MM-DD\"T\"HH24:MI:SS') AS x,
                count(*)::bigint AS y
         FROM browser_errors WHERE project_id = $3 AND created_at >= $4 AND created_at < $5
         GROUP BY 1 ORDER BY 1"
    ))
    .bind(params.unit())
    .bind(params.tz())
    .bind(id)
    .bind(r.start)
    .bind(r.end)
    .fetch_all(&state.pool)
    .await?;
    let out: Vec<Value> = rows.into_iter().map(|(x, y)| json!({"x": x, "y": y})).collect();
    Ok(Json(json!({ "errors": out })))
}

/// Rule-based insight cards: detect release-over-release error spikes per
/// (browser, os, page). No AI — pure aggregation.
async fn errors_insights(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Query(params): Query<RangeParams>,
) -> AppResult<Json<Value>> {
    authorize_project(&state.pool, user.user_id, id).await?;
    let r = params.range();

    // errors grouped by (release, browser, os, page)
    let rows = sqlx::query_as::<_, (Option<String>, Option<String>, Option<String>, Option<String>, i64)>(
        "SELECT release, browser, os, page, count(*)::bigint
         FROM browser_errors
         WHERE project_id = $1 AND created_at >= $2 AND created_at < $3
         GROUP BY release, browser, os, page",
    )
    .bind(id).bind(r.start).bind(r.end)
    .fetch_all(&state.pool).await?;

    // aggregate counts per release and per (browser,os,page) across releases
    let mut per_release: HashMap<String, i64> = HashMap::new();
    for (rel, _, _, _, c) in &rows {
        if let Some(rel) = rel {
            *per_release.entry(rel.clone()).or_default() += c;
        }
    }
    let mut releases: Vec<(String, i64)> = per_release.into_iter().collect();
    releases.sort_by(|a, b| a.0.cmp(&b.0));

    let mut insights: Vec<Value> = Vec::new();
    if releases.len() >= 2 {
        let (prev_rel, prev_c) = &releases[releases.len() - 2];
        let (cur_rel, cur_c) = &releases[releases.len() - 1];
        if *cur_c > 0 && *prev_c >= 0 {
            let pct = if *prev_c == 0 {
                100.0
            } else {
                ((*cur_c as f64 - *prev_c as f64) / *prev_c as f64) * 100.0
            };
            if pct >= 25.0 {
                insights.push(json!({
                    "kind": "release_spike",
                    "severity": if pct >= 100.0 { "high" } else { "medium" },
                    "message": format!(
                        "Errors increased by {:.0}% on release {} compared to {}.",
                        pct, cur_rel, prev_rel
                    ),
                    "release": cur_rel,
                    "previousRelease": prev_rel,
                    "change": pct,
                }));
            }
        }
    }

    // top (browser, os, page) hotspot
    let mut hotspots: HashMap<(String, String, String), i64> = HashMap::new();
    for (_, b, o, p, c) in &rows {
        let key = (
            b.clone().unwrap_or_default(),
            o.clone().unwrap_or_default(),
            p.clone().unwrap_or_default(),
        );
        *hotspots.entry(key).or_default() += c;
    }
    if let Some(((b, o, p), c)) = hotspots.into_iter().max_by_key(|(_, c)| *c) {
        if c > 0 && !b.is_empty() {
            insights.push(json!({
                "kind": "hotspot",
                "severity": "info",
                "message": format!("{} {} errors are concentrated on {} ({} events).",
                    b, o, if p.is_empty() { "several pages".into() } else { p }, c),
            }));
        }
    }

    Ok(Json(json!({ "insights": insights })))
}
