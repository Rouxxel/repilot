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
