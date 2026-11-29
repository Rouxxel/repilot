"""Tavily regulatory grounding service with in-memory/disk TTL cache and domain_rules.json fallback."""

from __future__ import annotations

import asyncio
import os
import threading
import time
from pathlib import Path
from typing import Any, Optional

from src.core_specs.data.data_loader import data_loader
from src.models.visit_models import FlagItem, RegulatoryCitation, StageTrace
from src.utils import secure_file_io
from src.utils.custom_logger import log_handler

BACKEND_DIR = Path(__file__).resolve().parents[3]
DEFAULT_TAVILY_CACHE_PATH = BACKEND_DIR / "data" / "store" / "tavily_cache.json"

_TOPIC_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "TRGS_519",
        (
            "asbestos",
            "asbest",
            "eternit",
            "welleternit",
            "trgs 519",
            "trgs_519",
            "fibre-cement",
            "fiber-cement",
            "faserzement",
        ),
    ),
    (
        "VDE_AR_N_4100",
        (
            "vde-ar-n 4100",
            "vde_ar_n_4100",
            "vde 4100",
            "meter cabinet",
            "zählerschrank",
            "zaehlerschrank",
            "diazed",
            "neozed",
            "schraubsicherung",
            "sls",
            "apz",
            "surge protection",
            "überspannungsschutz",
        ),
    ),
    (
        "TA_LAERM",
        (
            "ta lärm",
            "ta laerm",
            "ta_laerm",
            "acoustic setback",
            "noise setback",
            "heat pump noise",
            "35 db",
            "sound pressure",
            "schall",
            "neighbor window",
            "neighbour window",
        ),
    ),
    (
        "ENWG_14A",
        (
            "14a",
            "enwg",
            "enwg_14a",
            "controllable consumption",
            "controllable load",
            "steuerbare verbrauchseinrichtung",
            "dimming readiness",
            "grid-operator dimming",
        ),
    ),
    (
        "R290_SAFETY",
        (
            "r290",
            "r-290",
            "propane",
            "propan",
            "protective zone",
            "schutzbereich",
            "din en 378",
        ),
    ),
    (
        "ROOF_INTEGRITY",
        (
            "cracked tile",
            "cracked or displaced roof tiles",
            "broken tile",
            "damaged roof tile",
            "spalling",
            "dachziegel",
            "zvdh",
        ),
    ),
    (
        "INSTALLATION_CLEARANCE",
        (
            "cellar ceiling",
            "narrow access",
            "einbringweg",
            "kippmass",
            "vdi 4645",
            "tilt-up",
            "doorway width",
        ),
    ),
)

_MAX_SUMMARY_CHARS = 360


def _is_valid_api_key(raw: Optional[str]) -> bool:
    """Return True when an API key is non-empty and not a .env.example placeholder."""
    if not raw:
        return False
    stripped = raw.strip()
    if not stripped:
        return False
    lowered = stripped.lower()
    return not (lowered.startswith("your_") and lowered.endswith("_here"))


def _truncate_summary(text: str, max_chars: int = _MAX_SUMMARY_CHARS) -> str:
    """Collapse whitespace and trim a regulatory summary to a concise length."""
    cleaned = " ".join(text.split())
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 1].rstrip() + "…"


class TavilyService:
    """Queries Tavily Search for German regulatory citations with TTL + disk caching and curated fallback."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        ttl_seconds: int = 3600,
        cache_path: Optional[Path] = None,
    ) -> None:
        self._explicit_api_key = api_key
        self._ttl_seconds = max(1, int(ttl_seconds))
        self._cache_path = (
            Path(cache_path) if cache_path is not None else DEFAULT_TAVILY_CACHE_PATH
        ).resolve()
        self._lock = threading.RLock()
        self._cache: dict[tuple[str, str], tuple[float, RegulatoryCitation, bool]] = {}
        self._load_disk_cache()

    @property
    def cache_path(self) -> Path:
        """Return the resolved path of the persistent regulatory citation cache."""
        return self._cache_path

    def _load_disk_cache(self) -> None:
        """Load unexpired cached citations from disk; ignore missing or unreadable files."""
        try:
            raw = secure_file_io.read_json(self._cache_path, default=None)
        except Exception as exc:
            log_handler.warning(
                "Could not read Tavily disk cache at '%s'; starting with empty cache: %s",
                self._cache_path,
                exc,
            )
            return

        if not isinstance(raw, dict):
            return
        entries = raw.get("entries")
        if not isinstance(entries, list):
            return

        now = time.time()
        loaded: dict[tuple[str, str], tuple[float, RegulatoryCitation, bool]] = {}
        for item in entries:
            if not isinstance(item, dict):
                continue
            topic_key = item.get("topic_key")
            query = item.get("query")
            cached_at = item.get("cached_at")
            citation_data = item.get("citation")
            if (
                not isinstance(topic_key, str)
                or not isinstance(query, str)
                or not isinstance(cached_at, (int, float))
                or not isinstance(citation_data, dict)
            ):
                continue
            if (now - float(cached_at)) >= self._ttl_seconds:
                continue
            try:
                citation = RegulatoryCitation.model_validate(citation_data)
            except Exception:
                continue
            was_live = bool(item.get("was_live", True))
            loaded[(topic_key, query)] = (float(cached_at), citation, was_live)

        with self._lock:
            self._cache.update(loaded)

    def _save_disk_cache(self) -> None:
        """Persist unexpired live citations atomically via secure_file_io; never fail lookups."""
        now = time.time()
        with self._lock:
            entries = [
                {
                    "topic_key": topic_key,
                    "query": query,
                    "cached_at": cached_at,
                    "was_live": was_live,
                    "citation": citation.model_dump(mode="json"),
                }
                for (topic_key, query), (cached_at, citation, was_live) in self._cache.items()
                if was_live and (now - cached_at) < self._ttl_seconds
            ]
            payload = {"version": 1, "entries": entries}
            try:
                secure_file_io.write_json(self._cache_path, payload)
            except Exception as exc:
                log_handler.warning(
                    "Could not persist Tavily disk cache at '%s': %s",
                    self._cache_path,
                    exc,
                )

    def _resolve_api_key(self) -> Optional[str]:
        candidate = self._explicit_api_key if self._explicit_api_key is not None else os.getenv("TAVILY_API_KEY")
        if _is_valid_api_key(candidate):
            return candidate.strip()  # type: ignore[union-attr]
        return None

    def is_configured(self) -> bool:
        """Return True when a non-placeholder Tavily API key is available."""
        return self._resolve_api_key() is not None

    def clear_cache(self) -> None:
        """Clear all cached regulatory lookup entries."""
        with self._lock:
            self._cache.clear()

    def _curated_citation(self, topic_key: str) -> RegulatoryCitation:
        """Return the curated citation from domain_rules.json for topic_key, or a safe default."""
        refs: dict[str, Any] = data_loader.get("regulatory_references", {})
        entry = refs.get(topic_key)
        if isinstance(entry, dict):
            return RegulatoryCitation(
                title=str(entry.get("title") or topic_key),
                summary=str(entry.get("summary") or ""),
                url=entry.get("url"),
            )
        return RegulatoryCitation(
            title=f"German Regulatory Reference ({topic_key})",
            summary="Verify applicable German building, electrical, and safety standards prior to installation.",
            url=None,
        )

    def _default_query_for_topic(self, topic_key: str) -> str:
        refs: dict[str, Any] = data_loader.get("regulatory_references", {})
        entry = refs.get(topic_key)
        if isinstance(entry, dict) and entry.get("search_query"):
            return str(entry["search_query"])
        return f"{topic_key} Germany residential PV heat pump regulation"

    @staticmethod
    def _match_topic_key(flag: FlagItem) -> Optional[str]:
        haystack = f"{flag.title} {flag.description}".lower()
        for topic_key, keywords in _TOPIC_KEYWORDS:
            if any(keyword in haystack for keyword in keywords):
                return topic_key
        return None

    async def _lookup_with_meta(
        self,
        topic_key: str,
        query: str,
        *,
        persist: bool = True,
    ) -> tuple[RegulatoryCitation, bool, bool]:
        """Lookup a citation returning (citation, used_live_tavily, cache_hit)."""
        cache_key = (topic_key, query)
        now = time.time()
        with self._lock:
            cached = self._cache.get(cache_key)
        if cached is not None:
            cached_at, citation, was_live = cached
            if (now - cached_at) < self._ttl_seconds:
                return citation, was_live, True

        api_key = self._resolve_api_key()
        if api_key is not None:
            try:
                from tavily import AsyncTavilyClient

                client = AsyncTavilyClient(api_key=api_key)
                response = await client.search(
                    query=query,
                    max_results=2,
                    search_depth="basic",
                )
                results = response.get("results") if isinstance(response, dict) else None
                if isinstance(results, list) and results:
                    top = results[0] if isinstance(results[0], dict) else {}
                    fallback = self._curated_citation(topic_key)
                    title = str(top.get("title") or fallback.title).strip()
                    raw_summary = str(top.get("content") or top.get("snippet") or fallback.summary).strip()
                    summary = _truncate_summary(raw_summary) if raw_summary else fallback.summary
                    url = top.get("url") or fallback.url
                    citation = RegulatoryCitation(title=title, summary=summary, url=url)
                    with self._lock:
                        self._cache[cache_key] = (time.time(), citation, True)
                    if persist:
                        self._save_disk_cache()
                    return citation, True, False
            except Exception as exc:
                log_handler.warning(
                    "Tavily lookup failed for topic '%s'; falling back to curated domain_rules.json: %s",
                    topic_key,
                    exc,
                )

        citation = self._curated_citation(topic_key)
        with self._lock:
            self._cache[cache_key] = (time.time(), citation, False)
        return citation, False, False

    async def lookup_regulation(self, topic_key: str, query: str) -> RegulatoryCitation:
        """Return a Tavily-grounded or curated RegulatoryCitation with in-memory/disk TTL caching."""
        citation, _, _ = await self._lookup_with_meta(topic_key, query)
        return citation

    async def enrich_flags(self, flags: list[FlagItem]) -> tuple[list[FlagItem], StageTrace]:
        """Attach regulatory citations to high/medium flags referencing German domain regulations."""
        started = time.perf_counter()

        flag_targets: list[Optional[tuple[str, str]]] = []
        unique_lookups: list[tuple[str, str]] = []
        seen_keys: set[tuple[str, str]] = set()

        for flag in flags:
            if flag.level not in ("high", "medium") or flag.regulatoryCitation is not None:
                flag_targets.append(None)
                continue

            topic_key = self._match_topic_key(flag)
            if topic_key is None:
                flag_targets.append(None)
                continue

            key = (topic_key, self._default_query_for_topic(topic_key))
            flag_targets.append(key)
            if key not in seen_keys:
                seen_keys.add(key)
                unique_lookups.append(key)

        lookup_results: dict[tuple[str, str], tuple[RegulatoryCitation, bool, bool]] = {}
        if unique_lookups:
            resolved = await asyncio.gather(
                *(self._lookup_with_meta(topic_key, query, persist=False) for topic_key, query in unique_lookups)
            )
            any_new_live = False
            for key, result in zip(unique_lookups, resolved, strict=True):
                lookup_results[key] = result
                _, used_live, was_cache_hit = result
                if used_live and not was_cache_hit:
                    any_new_live = True
            if any_new_live:
                self._save_disk_cache()

        enriched: list[FlagItem] = []
        enriched_count = 0
        live_count = 0
        fallback_count = 0
        cache_hits = 0
        topics_used: set[str] = set()
        consumed_keys: set[tuple[str, str]] = set()

        for flag, key in zip(flags, flag_targets, strict=True):
            if key is None:
                enriched.append(flag)
                continue

            topic_key, _ = key
            citation, used_live, was_cache_hit = lookup_results[key]
            effective_cache_hit = was_cache_hit or (key in consumed_keys)
            consumed_keys.add(key)

            enriched.append(flag.model_copy(update={"regulatoryCitation": citation}))
            enriched_count += 1
            topics_used.add(topic_key)
            if effective_cache_hit:
                cache_hits += 1
            if used_live:
                live_count += 1
            else:
                fallback_count += 1

        duration_ms = int((time.perf_counter() - started) * 1000)
        if live_count > 0:
            provider = "tavily"
            model = "tavily-search-basic"
            fallback_used = fallback_count > 0
        elif enriched_count == 0 and self.is_configured():
            provider = "tavily"
            model = "tavily-search-basic"
            fallback_used = False
        else:
            provider = "deterministic"
            model = "domain_rules_fallback"
            fallback_used = enriched_count > 0 or not self.is_configured()

        trace = StageTrace(
            stage="regulatory_grounding",
            provider=provider,
            model=model,
            durationMs=duration_ms,
            fallbackUsed=fallback_used,
            summary={
                "totalFlags": len(flags),
                "enrichedCount": enriched_count,
                "liveLookups": live_count,
                "fallbackLookups": fallback_count,
                "cacheHits": cache_hits,
                "topics": sorted(topics_used),
            },
        )
        return enriched, trace


tavily_service = TavilyService()
