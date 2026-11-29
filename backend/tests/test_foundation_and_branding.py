"""Foundation, sanitization, configuration, CORS, and health-endpoint tests for M1-01."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from main import create_app
from src.core_specs.configuration.config_loader import CONFIG_FILE_PATH, config_loader, read_data_from_config_json
from src.core_specs.data.data_loader import DATA_FILE_PATH, data_loader, read_data_from_data_json

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

SKIP_SCAN_DIRS = {
    ".pytest_cache",
    ".pytest_tmp",
    ".ruff_cache",
    ".mypy_cache",
    "__pycache__",
    "logs",
    "venv",
    ".venv",
}

EXPECTED_ENV_KEYS = (
    "GEMINI_API_KEY",
    "GEMINI_FAST_MODEL",
    "GEMINI_REASONING_MODEL",
    "NEBIUS_API_KEY",
    "NEBIUS_BASE_URL",
    "NEBIUS_VLM_MODEL",
    "NEBIUS_LLM_MODEL",
    "GRADIUM_API_KEY",
    "GRADIUM_VOICE_ID",
    "TAVILY_API_KEY",
    "CLICKHOUSE_ENABLED",
    "CLICKHOUSE_HOST",
    "CLICKHOUSE_PORT",
    "CLICKHOUSE_USER",
    "CLICKHOUSE_PASSWORD",
    "CLICKHOUSE_DATABASE",
    "ALLOWED_ORIGINS",
    "SERVER_PORT",
    "HOST",
    "LOG_LEVEL",
    "API_TITLE",
    "API_VERSION",
    "API_DESCRIPTION",
)

EXPECTED_REQUIREMENTS = (
    "fastapi",
    "starlette",
    "uvicorn",
    "pydantic>=2.14",
    "python-multipart",
    "python-dotenv",
    "slowapi",
    "pillow",
    "httpx",
    "cryptography",
    "pyyaml",
    "phonenumbers",
    "google-genai",
    "openai",
    "gradium",
    "tavily-python",
    "clickhouse-connect",
    "pytest",
    "pytest-asyncio",
    "ruff",
)


def _forbidden_terms() -> tuple[str, ...]:
    """Build forbidden legacy substrings without embedding literal matches in backend/."""
    return (
        " ".join(("rest", "api", "template")),
        "_".join(("rest", "api", "template")),
        "_".join(("python", "rest", "api", "template")),
        "_".join(("example", "router")),
        "_".join(("models", "example")),
        "_".join(("example", "item", "service")),
        "_".join(("specific", "router", "group")),
        "_".join(("example", "endpoint")),
        "_".join(("general", "data")),
        "".join(("sub", "section")),
        "".join(("re", "dis")),
    )


def test_legacy_directory_and_modules_removed() -> None:
    """Verify legacy starter directory and all removed cache/router/model modules are gone."""
    legacy_dir_name = "_".join(("python", "rest", "api", "template"))
    assert not (REPO_ROOT / legacy_dir_name).exists()

    removed_paths = (
        BACKEND_DIR / "src" / "resources" / "cache",
        BACKEND_DIR / "src" / "api_endpoints" / "routers" / ("_".join(("specific", "router", "group", "1"))),
        BACKEND_DIR / "src" / "api_endpoints" / "routers" / ("_".join(("specific", "router", "group", "2"))),
        BACKEND_DIR / "src" / "models" / ("_".join(("models", "example")) + ".py"),
        BACKEND_DIR / "src" / "resources" / ("_".join(("example", "item", "service")) + ".py"),
        BACKEND_DIR / "src" / "core_specs" / "data" / ("_".join(("general", "data")) + ".json"),
    )
    for path in removed_paths:
        assert not path.exists(), f"Legacy file or directory still exists: {path}"


def test_backend_contains_zero_legacy_branding_or_cache_references() -> None:
    """Recursively scan all files in backend/ to enforce zero legacy/cache references."""
    forbidden = _forbidden_terms()
    violations: list[str] = []

    for file_path in BACKEND_DIR.rglob("*"):
        if any(part in SKIP_SCAN_DIRS for part in file_path.parts):
            continue
        if not file_path.is_file():
            continue
        if file_path.name == ".env" or (file_path.name.startswith(".env.") and file_path.name != ".env.example"):
            continue

        rel_path = file_path.relative_to(BACKEND_DIR).as_posix()
        lowered_path = rel_path.lower()
        for term in forbidden:
            if term in lowered_path:
                violations.append(f"{rel_path}: path contains '{term}'")

        content = file_path.read_text(encoding="utf-8").lower()
        for term in forbidden:
            if term in content:
                violations.append(f"{rel_path}: content contains '{term}'")

    assert violations == [], "Found forbidden legacy references:\n" + "\n".join(violations)


def test_requirements_txt_is_clean_utf8_with_repilot_packages() -> None:
    """Ensure requirements.txt is valid UTF-8 (no null bytes/UTF-16 BOM) and declares Repilot deps."""
    req_path = BACKEND_DIR / "requirements.txt"
    raw = req_path.read_bytes()

    assert b"\x00" not in raw, "requirements.txt contains null bytes (likely UTF-16 encoding)"
    assert not raw.startswith((b"\xff\xfe", b"\xfe\xff")), "requirements.txt has a UTF-16 BOM"

    decoded = raw.decode("utf-8")
    lowered = decoded.lower()
    assert "".join(("re", "dis")) not in lowered

    for expected in EXPECTED_REQUIREMENTS:
        assert expected in lowered, f"Missing required dependency '{expected}' in requirements.txt"


def test_env_example_documents_all_partner_and_server_variables() -> None:
    """Verify .env.example includes all Repilot placeholders and zero legacy/live secrets."""
    env_example_path = BACKEND_DIR / ".env.example"
    lines = env_example_path.read_text(encoding="utf-8").splitlines()

    parsed: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        parsed[key.strip()] = value.strip()

    for key in EXPECTED_ENV_KEYS:
        assert key in parsed, f"Missing '{key}' in backend/.env.example"

    for legacy_key in ("E_PRIVATE_KEY", "E_PUBLIC_KEY", "POSTGRES_DB", "DATABASE_URL"):
        assert legacy_key not in parsed

    for secret_key in ("GEMINI_API_KEY", "NEBIUS_API_KEY", "GRADIUM_API_KEY", "TAVILY_API_KEY"):
        val = parsed[secret_key]
        assert val.startswith("your_") and val.endswith("_here"), (
            f"{secret_key} must use a safe placeholder in .env.example"
        )


def test_config_and_domain_rules_load_independently_of_cwd(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Confirm config_loader and data_loader resolve files via __file__ regardless of CWD."""
    monkeypatch.chdir(tmp_path)

    cfg = read_data_from_config_json(CONFIG_FILE_PATH, exit_on_error=False)
    assert cfg is not None
    assert cfg == config_loader
    for group in ("root", "presets", "visits", "voice", "followup", "evals"):
        assert group in cfg["endpoints"], f"Missing endpoint config group '{group}'"

    rules = read_data_from_data_json(DATA_FILE_PATH, exit_on_error=False)
    assert rules is not None
    assert rules == data_loader
    assert len(rules["hazard_rules"]) >= 5
    for reg_code in ("TRGS_519", "ENWG_14A", "TA_LAERM", "VDE_AR_N_4100"):
        assert reg_code in rules["regulatory_references"]


def test_root_endpoint_health_and_integration_flags(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify GET / returns Repilot service health and dynamic partner readiness booleans."""
    response = client.get("/")
    assert response.status_code == 200
    body = response.json()

    assert body["status"] == "ok"
    assert body["service"] == "repilot-api"
    assert isinstance(body["version"], str) and body["version"]
    assert "".join(("re", "dis")) not in body
    assert body["integrations"] == {
        "gemini": False,
        "nebius": False,
        "gradium": False,
        "tavily": False,
        "clickhouse": False,
    }

    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
    assert client.get("/").json()["integrations"]["gemini"] is False

    monkeypatch.setenv("GEMINI_API_KEY", "configured-gemini-key")
    monkeypatch.setenv("NEBIUS_API_KEY", "configured-nebius-key")
    monkeypatch.setenv("GRADIUM_API_KEY", "configured-gradium-key")
    monkeypatch.setenv("TAVILY_API_KEY", "configured-tavily-key")
    monkeypatch.setenv("CLICKHOUSE_ENABLED", "true")

    configured_body = client.get("/").json()
    assert configured_body["integrations"] == {
        "gemini": True,
        "nebius": True,
        "gradium": True,
        "tavily": True,
        "clickhouse": True,
    }


def test_cors_middleware_enforces_allowed_origins(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify CORSMiddleware permits configured ALLOWED_ORIGINS and rejects unlisted origins."""
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    default_client = TestClient(create_app())

    allowed_preflight = default_client.options(
        "/",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed_preflight.status_code == 200
    assert allowed_preflight.headers.get("access-control-allow-origin") == "http://localhost:5173"

    blocked_preflight = default_client.options(
        "/",
        headers={
            "Origin": "https://untrusted.attacker.org",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in blocked_preflight.headers

    monkeypatch.setenv("ALLOWED_ORIGINS", "https://copilot.reonic.de, https://staging.reonic.de")
    custom_client = TestClient(create_app())

    custom_allowed = custom_client.options(
        "/",
        headers={
            "Origin": "https://copilot.reonic.de",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert custom_allowed.status_code == 200
    assert custom_allowed.headers.get("access-control-allow-origin") == "https://copilot.reonic.de"

    localhost_now_blocked = custom_client.options(
        "/",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in localhost_now_blocked.headers


def test_favicon_endpoint_returns_icon_bytes(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Verify GET /favicon.ico returns HTTP 200 with valid ICO bytes and fallback support."""
    import main as main_module

    response = client.get("/favicon.ico")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/x-icon")
    assert len(response.content) > 0
    assert response.content.startswith(b"\x00\x00\x01\x00")

    monkeypatch.setattr(main_module, "_FAVICON_PATH", tmp_path / "missing-favicon.ico")
    fallback_response = client.get("/favicon.ico")
    assert fallback_response.status_code == 200
    assert fallback_response.headers["content-type"].startswith("image/x-icon")
    assert len(fallback_response.content) > 0
    assert fallback_response.content.startswith(b"\x00\x00\x01\x00")


def test_cloud_deployment_readiness_configs_and_cors_normalization(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify cloud PORT precedence, trailing-slash CORS normalization, and PaaS config files."""
    import json

    import main as main_module

    monkeypatch.setenv("ALLOWED_ORIGINS", "https://repilot.vercel.app/ , http://localhost:5173/")
    assert main_module.get_allowed_origins() == [
        "https://repilot.vercel.app",
        "http://localhost:5173",
    ]

    monkeypatch.setenv("SERVER_PORT", "8100")
    monkeypatch.delenv("PORT", raising=False)
    assert main_module.get_server_port() == 8100

    monkeypatch.setenv("PORT", "10000")
    assert main_module.get_server_port() == 10000

    repo_root = BACKEND_DIR.parent
    vercel_cfg = json.loads((repo_root / "frontend" / "vercel.json").read_text(encoding="utf-8"))
    assert vercel_cfg["framework"] == "vite"
    assert vercel_cfg["outputDirectory"] == "dist"

    railway_cfg = json.loads((repo_root / "railway.json").read_text(encoding="utf-8"))
    assert railway_cfg["deploy"]["healthcheckPath"] == "/health"

    render_yaml = (repo_root / "render.yaml").read_text(encoding="utf-8")
    assert "healthCheckPath: /health" in render_yaml
    assert "uvicorn main:app --app-dir backend" in render_yaml

    health_resp = TestClient(create_app()).get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "ok"
