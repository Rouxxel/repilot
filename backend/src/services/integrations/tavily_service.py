"""Tavily regulatory grounding service with in-memory TTL cache and domain_rules.json fallback."""

from __future__ import annotations

import os
import time
from typing import Any, Optional

from src.core_specs.data.data_loader import data_loader
from src.models.visit_models import FlagItem, RegulatoryCitation, StageTrace
from src.utils.custom_logger import log_handler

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
    """Queries Tavily Search for German regulatory citations with TTL caching and curated fallback."""

    def __init__(self, api_key: Optional[str] = None, ttl_seconds: int = 3600) -> None:
        self._explicit_api_key = api_key
        self._ttl_seconds = max(1, int(ttl_seconds))
        self._cache: dict[tuple[str, str], tuple[float, RegulatoryCitation, bool]] = {}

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

    async def _lookup_with_meta(self, topic_key: str, query: str) -> tuple[RegulatoryCitation, bool, bool]:
        """Lookup a citation returning (citation, used_live_tavily, cache_hit)."""
        cache_key = (topic_key, query)
        now = time.monotonic()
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
                    self._cache[cache_key] = (now, citation, True)
                    return citation, True, False
            except Exception as exc:
                log_handler.warning(
                    "Tavily lookup failed for topic '%s'; falling back to curated domain_rules.json: %s",
                    topic_key,
                    exc,
                )

        citation = self._curated_citation(topic_key)
        self._cache[cache_key] = (now, citation, False)
        return citation, False, False

    async def lookup_regulation(self, topic_key: str, query: str) -> RegulatoryCitation:
        """Return a Tavily-grounded or curated RegulatoryCitation with in-memory TTL caching."""
        citation, _, _ = await self._lookup_with_meta(topic_key, query)
        return citation

    async def enrich_flags(self, flags: list[FlagItem]) -> tuple[list[FlagItem], StageTrace]:
        """Attach regulatory citations to high/medium flags referencing German domain regulations."""
        started = time.perf_counter()
        enriched: list[FlagItem] = []
        enriched_count = 0
        live_count = 0
        fallback_count = 0
        cache_hits = 0
        topics_used: set[str] = set()

        for flag in flags:
            if flag.level not in ("high", "medium") or flag.regulatoryCitation is not None:
                enriched.append(flag)
                continue

            topic_key = self._match_topic_key(flag)
            if topic_key is None:
                enriched.append(flag)
                continue

            query = self._default_query_for_topic(topic_key)
            citation, used_live, was_cache_hit = await self._lookup_with_meta(topic_key, query)
            enriched.append(flag.model_copy(update={"regulatoryCitation": citation}))
            enriched_count += 1
            topics_used.add(topic_key)
            if was_cache_hit:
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
