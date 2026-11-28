const PRESERVED_ACRONYMS = new Set([
  'AI',
  'AC',
  'DC',
  'DHW',
  'EV',
  'HP',
  'ID',
  'JSON',
  'KW',
  'KWH',
  'OCR',
  'PDF',
  'PV',
  'SLS',
  'TA',
  'TRGS',
  'URL',
  'VDE',
]);

function splitIdentifierWords(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }

  return trimmed
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Converts snake_case, kebab-case, or camelCase identifiers into clean
 * sentence-cased human tags (e.g. "fingers_in_frame" -> "Fingers in frame",
 * "poor_lighting" -> "Poor lighting", "glare" -> "Glare").
 */
export function formatHumanTag(raw: string): string {
  const words = splitIdentifierWords(raw);
  if (words.length === 0) {
    return '';
  }

  return words
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (PRESERVED_ACRONYMS.has(upper)) {
        return upper;
      }
      const lower = word.toLowerCase();
      if (index === 0) {
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }
      return lower;
    })
    .join(' ');
}

/**
 * Converts snake_case, kebab-case, or camelCase identifiers into clean
 * Title Case labels (e.g. "totalBlocks" -> "Total Blocks",
 * "visibleItemCount" -> "Visible Item Count",
 * "checklist_index" -> "Checklist Index",
 * "checklist_engine" -> "Checklist Engine",
 * "meter_cabinet" -> "Meter Cabinet",
 * "needs_human" -> "Needs Human").
 */
export function formatCamelOrSnakeLabel(raw: string): string {
  const words = splitIdentifierWords(raw);
  if (words.length === 0) {
    return '';
  }

  return words
    .map((word) => {
      const upper = word.toUpperCase();
      if (PRESERVED_ACRONYMS.has(upper)) {
        return upper;
      }
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Formats a millisecond duration into adaptive human-readable units:
 * - < 1,000 ms: "2 ms", "840 ms"
 * - 1 s – 59.9 s: "9.7 seconds", "14.2 seconds"
 * - >= 60 s: "3m 4s", "4m 20s"
 */
export function formatDurationSeconds(durationMs: number): string {
  const safe = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  if (safe < 1000) {
    return `${Math.round(safe)} ms`;
  }
  const totalSeconds = safe / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)} seconds`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const remSeconds = Math.round(totalSeconds % 60);
  if (remSeconds === 60) {
    return `${minutes + 1}m 0s`;
  }
  return `${minutes}m ${remSeconds}s`;
}

/**
 * Formats an ISO-8601 timestamp into a readable local date & time
 * (e.g. "Nov 28, 2026, 11:24 PM").
 */
export function formatDisplayTimestamp(isoString: string): string {
  if (!isoString) {
    return '—';
  }
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString();
  }
}

/**
 * Formats an internal scorecard run ID (e.g. "eval_736d94cf0e34") into a
 * concise human badge ("Run #736d94cf").
 */
export function formatScorecardRunLabel(runId: string): string {
  const cleaned = runId.replace(/^(?:eval|run)[_-]+/i, '').trim();
  if (!cleaned) {
    return 'Latest Run';
  }
  return `Run #${cleaned.slice(0, 8)}`;
}
