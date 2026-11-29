-- =============================================================================
-- Migration 001: Initial Repilot Schema for PostgreSQL (Supabase-ready)
-- =============================================================================
-- Replaces ephemeral local JSON storage (backend/data/store/) with durable
-- relational tables matching backend/src/models/visit_models.py 1:1.
-- =============================================================================

BEGIN;

-- 1. Core Site Visit Sessions
CREATE TABLE IF NOT EXISTS visits (
    visit_id                TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    preset_id               TEXT,
    analysis_status         TEXT NOT NULL DEFAULT 'idle'
                            CHECK (analysis_status IN ('idle', 'running', 'completed', 'failed')),
    current_stage           TEXT,
    checklist_json          JSONB NOT NULL,
    transcript_json         JSONB,
    supplemental_notes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    pipeline_trace_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visits_updated_at ON visits (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_analysis_status ON visits (analysis_status);

-- 2. Uploaded & Preset Site Photos (metadata + Supabase Storage object key)
CREATE TABLE IF NOT EXISTS visit_photos (
    photo_id                TEXT NOT NULL,
    visit_id                TEXT NOT NULL REFERENCES visits(visit_id) ON DELETE CASCADE,
    file_name               TEXT NOT NULL,
    storage_bucket          TEXT NOT NULL DEFAULT 'visit-photos',
    storage_path            TEXT,
    public_url              TEXT NOT NULL,
    caption                 TEXT NOT NULL DEFAULT '',
    domain_pillar           TEXT,
    detected_category       TEXT NOT NULL DEFAULT 'unclassified',
    extracted_facts_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    quality_json            JSONB NOT NULL,
    assigned_slots_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (visit_id, photo_id)
);

CREATE INDEX IF NOT EXISTS idx_visit_photos_visit_id ON visit_photos (visit_id);

-- 3. Evaluated Checklist Item Results (evidence-grounded)
CREATE TABLE IF NOT EXISTS visit_items (
    visit_id                TEXT NOT NULL REFERENCES visits(visit_id) ON DELETE CASCADE,
    item_id                 TEXT NOT NULL,
    item_type               TEXT NOT NULL
                            CHECK (item_type IN ('Radio', 'Checkbox', 'Freetext', 'Image', 'Signature')),
    status                  TEXT NOT NULL
                            CHECK (status IN ('filled', 'missing', 'conflict', 'needs_human', 'hidden')),
    confidence              DOUBLE PRECISION CHECK (confidence IS NULL OR (confidence >= 0.0 AND confidence <= 1.0)),
    value_json              JSONB,
    display_value           TEXT NOT NULL DEFAULT '',
    conflict_options_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_json           JSONB NOT NULL DEFAULT '[]'::jsonb,
    note                    TEXT,
    user_overridden         BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (visit_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_visit_items_status ON visit_items (visit_id, status);

-- 4. Prioritized Safety, Conflict, Quality & Regulatory Flags
CREATE TABLE IF NOT EXISTS visit_flags (
    flag_id                     TEXT NOT NULL,
    visit_id                    TEXT NOT NULL REFERENCES visits(visit_id) ON DELETE CASCADE,
    level                       TEXT NOT NULL CHECK (level IN ('high', 'medium', 'low')),
    category                    TEXT NOT NULL CHECK (category IN ('hazard', 'conflict', 'missing', 'quality', 'regulatory')),
    domain_pillar               TEXT,
    title                       TEXT NOT NULL,
    description                 TEXT NOT NULL,
    related_item_ids_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_json               JSONB NOT NULL DEFAULT '[]'::jsonb,
    regulatory_citation_json    JSONB,
    resolved                    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (visit_id, flag_id)
);

CREATE INDEX IF NOT EXISTS idx_visit_flags_unresolved ON visit_flags (visit_id, resolved, level);

-- 5. Shared Tavily Regulatory Citation Cache (replaces local tavily_cache.json across replicas)
CREATE TABLE IF NOT EXISTS tavily_citation_cache (
    topic_key       TEXT PRIMARY KEY,
    citation_json   JSONB NOT NULL,
    cached_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ
);

-- 6. Automatic updated_at trigger helper
CREATE OR REPLACE FUNCTION set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_visits_updated_at ON visits;
CREATE TRIGGER trg_visits_updated_at
    BEFORE UPDATE ON visits
    FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_visit_items_updated_at ON visit_items;
CREATE TRIGGER trg_visit_items_updated_at
    BEFORE UPDATE ON visit_items
    FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_visit_flags_updated_at ON visit_flags;
CREATE TRIGGER trg_visit_flags_updated_at
    BEFORE UPDATE ON visit_flags
    FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

-- Note for Supabase multi-tenant Auth (future):
-- Enable Row Level Security (RLS) on visits, visit_photos, visit_items, and visit_flags
-- and add an org_id / consultant_id column once user authentication is introduced.

COMMIT;
