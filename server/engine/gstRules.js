/**
 * STRICT SOURCE-ONLY GST IDENTIFICATION MODULE
 *
 * Non-negotiable rules:
 * 1. ZERO GST calculations (never multiply by 1.18, never add 18%, never derive from ex-GST).
 * 2. If explicitly GST-inclusive -> display exact extracted percentage.
 * 3. If explicitly GST-exclusive -> display UNAVAILABLE.
 * 4. If GST status is NOT mentioned -> assume GST-inclusive and display exact extracted percentage.
 * 5. If both incl. GST and excl. GST are provided -> display ONLY the GST-inclusive percentage.
 */

export const GST_CLASS = {
  INCL_GST: 'INCL_GST',
  EXCL_GST: 'EXCL_GST',
  GST_COMPONENT_ONLY: 'GST_COMPONENT_ONLY',
  CUMULATIVE_PAYOUT: 'CUMULATIVE_PAYOUT',
  UNMENTIONED_ASSUMED_INCL: 'UNMENTIONED_ASSUMED_INCL',
};

const INCL_PATTERNS = [
  /includ(?:ing|es)\s*gst/i,
  /incl\.?\s*gst/i,
  /with\s*gst/i,
  /gst\s*inclusive/i,
  /inclusive\s*of\s*gst/i,
  /total\s*payout/i,
  /total\s*trail/i,
  /total\s*\(\s*incl\.?\s*gst\s*\)/i,
  /total\s*including\s*gst/i,
];

const EXCL_PATTERNS = [
  /exclud(?:ing|es)\s*gst/i,
  /excl\.?\s*gst/i,
  /ex[\s-]*gst/i,
  /without\s*gst/i,
  /gst\s*exclusive/i,
  /exclusive\s*of\s*(?:all\s*taxes|statutory\s*levies|gst)/i,
  /\bbase\s*(?:commission|brokerage|trail|rate)\b/i,
];

const GST_COMPONENT_PATTERNS = [
  /^\^?gst(?:\s*@\s*\d+%?)?(?:\s*amt)?\*?$/i,
  /^gst\s+on\s+/i,
];

export function isGstComponentHeader(headerText) {
  const full = (headerText || '').replace(/\s+/g, ' ').trim();
  const leaf = full.includes('|') ? full.split('|').pop().trim() : full;
  return GST_COMPONENT_PATTERNS.some((p) => p.test(full) || p.test(leaf));
}

/**
 * Classify a column header (combining multi-row stacked headers) into GST_CLASS.
 */
export function classifyRateColumnHeader(headerText, context = {}) {
  const h = (headerText || '').replace(/\s+/g, ' ').trim();
  if (!h) return GST_CLASS.UNMENTIONED_ASSUMED_INCL;
  const leaf = h.includes('|') ? h.split('|').pop().trim() : h;

  // Reject 3-year cumulative payout columns (e.g. Motilal Oswal "Total 3 Year Payout")
  if (/total\s*3\s*year\s*payout/i.test(h)) {
    return GST_CLASS.CUMULATIVE_PAYOUT;
  }

  // Reject pure GST tax component columns ("GST", "GST*", "GST @ 18%", "GST Amt", "GST on Year 1,2,3 Trail")
  if (isGstComponentHeader(h)) {
    return GST_CLASS.GST_COMPONENT_ONLY;
  }

  const hasExcl = EXCL_PATTERNS.some((p) => p.test(h));
  const hasIncl = INCL_PATTERNS.some((p) => p.test(h));

  if (hasIncl && !hasExcl) return GST_CLASS.INCL_GST;
  if (hasExcl && !hasIncl) return GST_CLASS.EXCL_GST;
  if (hasIncl && hasExcl) return GST_CLASS.EXCL_GST;

  // "Total" column alongside a GST tax column in the same table (e.g. "Trail | GST | Total")
  if (/\btotal\b/i.test(leaf) && context.tableHasGstComponentCol) {
    return GST_CLASS.INCL_GST;
  }

  // In a table with an explicit GST tax column ("Trail | GST | Total"), non-Total rate columns are ex-GST base columns
  if (context.tableHasGstComponentCol) {
    return GST_CLASS.EXCL_GST;
  }

  // Document-level declaration says exclusive of GST
  if (context.docExplicitlyExclGst) {
    return GST_CLASS.EXCL_GST;
  }

  // GST status is not mentioned anywhere -> assume GST-inclusive per policy
  return GST_CLASS.UNMENTIONED_ASSUMED_INCL;
}

/**
 * Normalize a raw numeric percentage string while preserving its exact original decimal precision.
 * @param {string|number} rawVal
 * @param {boolean} isBps - true if document states values are in basis points (bps), e.g. 89 bps = 0.89%
 */
export function parseExactPercentage(rawVal, isBps = false) {
  if (rawVal === null || rawVal === undefined) return null;
  const s = String(rawVal).trim();
  if (!s || /^(na|n\/a|nil|-|--|not\s*provided|unavailable)$/i.test(s)) {
    return null;
  }

  const match = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%?$/);
  if (!match) return null;

  const rawNumStr = match[1];
  const numeric = Number.parseFloat(rawNumStr);
  if (!Number.isFinite(numeric)) return null;

  if (isBps) {
    const pctNum = Math.round(numeric * 10000) / 1000000;
    const formatted = (numeric / 100).toFixed(rawNumStr.includes('.') ? rawNumStr.split('.')[1].length + 2 : 2);
    return {
      numeric: pctNum,
      display: `${formatted}%`,
      raw: `${s} bps`,
    };
  }

  return {
    numeric,
    display: `${rawNumStr}%`,
    raw: s,
  };
}

export function normalizeSchemeName(name) {
  return (name || '')
    .toLowerCase()
    .replace(/\(erstwhile[^)]*\)/gi, '')
    .replace(/\(formerly[^)]*\)/gi, '')
    .replace(/\(subscriptions?\s*suspended[^)]*\)/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
