# Repilot PostgreSQL / Supabase Migrations

SQL migrations prepared for transitioning Repilot from the ephemeral local JSON `VisitStore` (`backend/data/store/`) to durable **PostgreSQL (Supabase)** persistence.

## Migration Files

| File | Description |
| :--- | :--- |
| `001_initial_repilot_schema.sql` | Creates `visits`, `visit_photos`, `visit_items`, `visit_flags`, and `tavily_citation_cache` tables with foreign keys, indexes, and `updated_at` triggers. |

## How to Apply (When Your Supabase Project Is Ready)

### Option 1 — Supabase Dashboard SQL Editor
1. Open your Supabase project → **SQL Editor**.
2. Paste the contents of `001_initial_repilot_schema.sql` and click **Run**.

### Option 2 — `psql` CLI
```bash
psql "$DATABASE_URL" -f migrations/001_initial_repilot_schema.sql
```

### Option 3 — Supabase CLI
```bash
supabase db push
```

## Planned Implementation Backlog
Planned follow-up work includes the `PostgresVisitStore` adapter, Supabase Storage photo migration, and one-shot local-to-Postgres import CLI.
