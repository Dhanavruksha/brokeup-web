/**
 * Extracts year / financial year and effective period from document text and column headers.
 * Distinguishes Financial Years (e.g., FY 2026-27) from Calendar Years (e.g., 2026).
 */

import { parsePeriod } from './periods.js';

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

// fallbackYear is used only when neither the document nor its name states a year
export function extractPeriodAndYear(text, filename = '', fallbackYear = String(new Date().getFullYear())) {
  const combined = `${text || ''}\n${filename || ''}`;

  // 1. Check explicit date ranges like "01-Oct-2026 to 31-Dec-2026", "1st October 2026 to 31st December 2026", "Oct 26 to Dec 26"
  const rangePatterns = [
    /(\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]+[\s,-]+\d{4})\s*(?:to|till|-|–)\s*(\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]+[\s,-]+\d{4})/i,
    /([A-Za-z]+\s+\d{1,2},?\s+\d{4})\s*(?:to|till|-|–)\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i,
    /([A-Za-z]+\s+\d{4})\s*(?:to|till|-|–)\s*([A-Za-z]+\s+\d{4})/i,
    // Year written once: "1st October to 31st December 2026"
    /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9})\s+(?:to|till|-|–)\s+(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+20\d{2})/i,
  ];

  let effectivePeriod = null;
  for (const pat of rangePatterns) {
    const m = combined.match(pat);
    if (m) {
      effectivePeriod = `${m[1].trim()} to ${m[2].trim()}`.replace(/\s+/g, ' ');
      break;
    }
  }

  // Short years: "Oct 26 to Dec 26", "Jan 27 - Mar 27"
  let shortYear = null;
  if (!effectivePeriod) {
    const m = combined.match(/\b[A-Za-z]{3,9}\s*'?\d{2}\s*(?:to|till|-|–)\s*[A-Za-z]{3,9}\s*'?\d{2}\b(?![\s,]*20\d{2})/i);
    const period = m && parsePeriod(m[0]);
    if (period) {
      effectivePeriod = m[0].trim();
      shortYear = period.year;
    }
  }

  // Check "effective 1st October, 2026" or "from 01-Oct-2026 till further notice" or "October 2026"
  if (!effectivePeriod) {
    const singleRange = combined.match(/(?:effective|from|for\s+the\s+period)[^\n]{0,30}?(\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]+[\s,-]+\d{4})/i);
    if (singleRange) {
      effectivePeriod = `Effective ${singleRange[1].trim()}`;
    } else {
      const monthYear = combined.match(/(?:Structure|Period)[:\s]+([A-Za-z]+\s+20\d{2})/i);
      if (monthYear) effectivePeriod = monthYear[1].trim();
    }
  }

  // 2. Check Financial Year label if explicitly FY-labeled (e.g. "FY 2025-26", "FY2026-2027", "2025-26")
  // Note: If document primarily states a calendar date range like "October 01, 2026 to December 31, 2026",
  // keep Calendar Year "2026" unless it's explicitly an FY-only label.
  const fyMatch = combined.match(/\b(?:FY|F\.Y\.?)\s*[-]?\s*(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/i);

  // Extract 4-digit calendar years from effective period or header
  const periodYears = [];
  const targetForYear = effectivePeriod || combined.slice(0, 1500);
  const yearMatches = targetForYear.match(/\b(20\d{2})\b/g);
  if (yearMatches) {
    for (const y of yearMatches) {
      if (!periodYears.includes(y)) periodYears.push(y);
    }
  }

  if (periodYears.length === 0 && shortYear) periodYears.push(shortYear);

  if (periodYears.length > 0) {
    return {
      yearLabel: periodYears[0],
      yearType: 'CALENDAR',
      effectivePeriod: effectivePeriod || periodYears[0],
      fyHint: fyMatch ? `FY ${fyMatch[1]}-${fyMatch[2]}` : null,
    };
  }

  if (fyMatch) {
    return {
      yearLabel: `FY ${fyMatch[1]}-${fyMatch[2]}`,
      yearType: 'FINANCIAL',
      effectivePeriod: effectivePeriod || `FY ${fyMatch[1]}-${fyMatch[2]}`,
      fyHint: null,
    };
  }

  // Check standalone FY like 2024-25
  const slashFy = combined.match(/\b(20\d{2})\s*[-–/]\s*(\d{2})\b/);
  if (slashFy) {
    return {
      yearLabel: `FY ${slashFy[1]}-${slashFy[2]}`,
      yearType: 'FINANCIAL',
      effectivePeriod: effectivePeriod || `FY ${slashFy[1]}-${slashFy[2]}`,
      fyHint: null,
    };
  }

  // Fallback to current/filename year or Unknown
  const anyYear = combined.match(/\b(202[0-9])\b/);
  return {
    yearLabel: anyYear ? anyYear[1] : fallbackYear,
    yearType: 'CALENDAR',
    effectivePeriod: effectivePeriod || (anyYear ? anyYear[1] : 'Unspecified'),
    fyHint: null,
  };
}

export function extractYearFromHeaderLabel(headerText) {
  const h = (headerText || '').trim();
  const fy = h.match(/\b(?:FY\s*)?(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/i);
  if (fy) return { yearLabel: `FY ${fy[1]}-${fy[2]}`, yearType: 'FINANCIAL' };
  const cal = h.match(/\b(20\d{2})\b/);
  if (cal) return { yearLabel: cal[1], yearType: 'CALENDAR' };
  return null;
}
