# Agent Instructions

This repository contains the Repilot application.

## Project layout
- `backend/` - Python backend service and tests.
- `frontend/` - React/Vite frontend.
- `documentation/` - product, architecture, and operations documentation.
- `migrations/` - database migrations.
- `live_demo_kit/` - demo support materials.

## Development guidance
- Follow existing project conventions and keep changes focused.
- Never commit secrets or machine-local configuration.
- Run the relevant verification before finishing changes:
  - Backend tests: `python -m pytest backend/tests -q`
  - Frontend lint: `npm --prefix frontend run lint`
  - Frontend tests: `npm --prefix frontend run test`
  - Frontend build: `npm --prefix frontend run build`
