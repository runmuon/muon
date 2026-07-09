-- Muon V1 initial schema
-- PostgreSQL. Designed so a ClickHouse events backend can be added later
-- without touching the metadata tables (users / workspaces / projects / funnels).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- Identity & tenancy
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workspaces (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name       TEXT NOT NULL,
    slug       TEXT NOT NULL UNIQUE,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TYPE member_role AS ENUM ('owner', 'admin', 'member', 'viewer');

CREATE TABLE workspace_members (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         member_role NOT NULL DEFAULT 'member',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Projects (a project is a data source: website, ios, android, backend, desktop)
-- ---------------------------------------------------------------------------

CREATE TYPE project_kind AS ENUM ('web', 'ios', 'android', 'backend', 'desktop');

CREATE TABLE projects (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    domain       TEXT,
    kind         project_kind NOT NULL DEFAULT 'web',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_projects_workspace ON projects(workspace_id);

-- Public ingestion key. The tracker's data-project-id maps to a tracking key;
-- keys can be rotated without changing the project id.
CREATE TABLE tracking_keys (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL DEFAULT 'default',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ
);
CREATE INDEX idx_tracking_keys_project ON tracking_keys(project_id) WHERE revoked_at IS NULL;

-- Programmatic API keys (for the read/analytics API).
CREATE TABLE api_keys (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    prefix       TEXT NOT NULL,
    key_hash     TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX idx_api_keys_workspace ON api_keys(workspace_id);

-- ---------------------------------------------------------------------------
-- Visitors & sessions
-- ---------------------------------------------------------------------------

CREATE TABLE visitors (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    visitor_hash TEXT NOT NULL,          -- daily-rotating hash of ip+ua+salt
    external_id  TEXT,                    -- set via analytics.identify()
    first_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, visitor_hash)
);
CREATE INDEX idx_visitors_project ON visitors(project_id);

CREATE TABLE sessions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    visitor_id   UUID NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- denormalised entry context for fast breakdowns
    referrer_domain TEXT,
    utm_source   TEXT,
    utm_medium   TEXT,
    utm_campaign TEXT,
    utm_term     TEXT,
    utm_content  TEXT,
    browser      TEXT,
    os           TEXT,
    device       TEXT,
    screen       TEXT,
    language     TEXT,
    country      TEXT,
    release      TEXT
);
CREATE INDEX idx_sessions_project ON sessions(project_id);
CREATE INDEX idx_sessions_visitor ON sessions(visitor_id);
CREATE INDEX idx_sessions_started ON sessions(project_id, started_at);

-- ---------------------------------------------------------------------------
-- Events (everything is an event: page_view | custom | browser_error)
-- ---------------------------------------------------------------------------

CREATE TABLE events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id    UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    session_id    UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    visitor_id    UUID NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
    event_type    TEXT NOT NULL,          -- page_view | custom | browser_error
    event_name    TEXT,                   -- custom event name / error type
    url_path      TEXT,
    url_query     TEXT,
    page_title    TEXT,
    hostname      TEXT,
    referrer      TEXT,
    referrer_domain TEXT,
    utm_source    TEXT,
    utm_medium    TEXT,
    utm_campaign  TEXT,
    utm_term      TEXT,
    utm_content   TEXT,
    browser       TEXT,
    os            TEXT,
    device        TEXT,
    country       TEXT,
    language      TEXT,
    release       TEXT,
    properties    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_events_project_time ON events(project_id, created_at);
CREATE INDEX idx_events_type ON events(project_id, event_type, created_at);
CREATE INDEX idx_events_name ON events(project_id, event_name, created_at);
CREATE INDEX idx_events_path ON events(project_id, url_path, created_at);
CREATE INDEX idx_events_session ON events(session_id);
CREATE INDEX idx_events_props ON events USING GIN (properties);

-- Normalised custom-event properties for fast filtering / funnel matching.
CREATE TABLE event_properties (
    event_id     UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    key          TEXT NOT NULL,
    string_value TEXT,
    number_value DOUBLE PRECISION,
    PRIMARY KEY (event_id, key)
);
CREATE INDEX idx_event_props_key ON event_properties(key, string_value);

-- ---------------------------------------------------------------------------
-- Browser errors (lightweight, distilled — not a Sentry replacement)
-- ---------------------------------------------------------------------------

CREATE TABLE browser_errors (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    session_id          UUID REFERENCES sessions(id) ON DELETE SET NULL,
    visitor_id          UUID REFERENCES visitors(id) ON DELETE SET NULL,
    error_type          TEXT NOT NULL,      -- e.g. TypeError
    message             TEXT NOT NULL,
    message_fingerprint TEXT NOT NULL,      -- stable hash for grouping
    page                TEXT,
    browser             TEXT,
    os                  TEXT,
    release             TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_errors_project_time ON browser_errors(project_id, created_at);
CREATE INDEX idx_errors_fingerprint ON browser_errors(project_id, message_fingerprint, created_at);
CREATE INDEX idx_errors_release ON browser_errors(project_id, release, created_at);

-- ---------------------------------------------------------------------------
-- Goals & funnels
-- ---------------------------------------------------------------------------

CREATE TYPE step_kind AS ENUM ('pageview', 'event');

CREATE TABLE goals (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    kind        step_kind NOT NULL,
    match_value TEXT NOT NULL,              -- url path or custom event name
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_goals_project ON goals(project_id);

CREATE TABLE funnels (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_funnels_project ON funnels(project_id);

CREATE TABLE funnel_steps (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    funnel_id   UUID NOT NULL REFERENCES funnels(id) ON DELETE CASCADE,
    step_order  INT NOT NULL,
    name        TEXT NOT NULL,
    kind        step_kind NOT NULL,
    match_value TEXT NOT NULL,
    UNIQUE (funnel_id, step_order)
);
CREATE INDEX idx_funnel_steps_funnel ON funnel_steps(funnel_id);
