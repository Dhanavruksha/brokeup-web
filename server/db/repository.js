import { walkFiles, extractSingleFile, DEFAULT_SOURCE_DIR } from '../engine/extractor.js';
import { parsePeriod, pickForDate, isPartOfQuarter } from '../engine/periods.js';
import { seedAmcDirectory } from './amcDirectory.js';
import { getMeta, setMeta } from './schema.js';

export function getDirectorySummary(db) {
  const amcs = db.prepare(`
    SELECT
      a.id, a.slug, a.name, a.short_name, a.aliases, a.has_source_file, a.last_updated,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 THEN r.normalized_scheme END) AS total_schemes,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 AND r.rate_incl_gst IS NOT NULL THEN r.normalized_scheme END) AS schemes_with_incl_gst,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 AND r.rate_excl_gst IS NOT NULL THEN r.normalized_scheme END) AS schemes_with_excl_gst,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 AND r.gst_status = 'BOTH' THEN r.normalized_scheme END) AS schemes_with_both,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 AND r.gst_status = 'EXCL_ONLY' THEN r.normalized_scheme END) AS schemes_excl_only,
      COUNT(DISTINCT CASE WHEN r.is_archived = 0 AND r.needs_verification = 1 THEN r.id END) AS pending_verifications
    FROM amcs a
    LEFT JOIN brokerage_records r ON r.amc_id = a.id
    GROUP BY a.id
    ORDER BY a.has_source_file DESC, a.name ASC
  `).all();

  const openable = openableAmcIds(db);
  const formatted = amcs.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.short_name,
    aliases: JSON.parse(row.aliases || '[]'),
    hasSourceFile: Boolean(row.has_source_file),
    canOpen: openable.has(row.id),
    status: row.has_source_file ? 'AVAILABLE' : 'UNDEALT',
    lastUpdated: row.last_updated,
    totalSchemes: row.total_schemes || 0,
    schemesWithInclGst: row.schemes_with_incl_gst || 0,
    schemesWithExclGst: row.schemes_with_excl_gst || 0,
    schemesWithBoth: row.schemes_with_both || 0,
    schemesExclOnly: row.schemes_excl_only || 0,
    pendingVerifications: row.pending_verifications || 0,
  }));

  const availableAmcs = formatted.filter((a) => a.hasSourceFile).length;
  const undealtAmcs = formatted.filter((a) => !a.hasSourceFile).length;

  const statsRow = db.prepare(`
    SELECT
      COUNT(*) AS total_records,
      SUM(CASE WHEN rate_incl_gst IS NOT NULL THEN 1 ELSE 0 END) AS incl_gst_count,
      SUM(CASE WHEN rate_excl_gst IS NOT NULL THEN 1 ELSE 0 END) AS excl_gst_count,
      SUM(CASE WHEN gst_status = 'BOTH' THEN 1 ELSE 0 END) AS both_count,
      SUM(CASE WHEN gst_status = 'INCL_ONLY' THEN 1 ELSE 0 END) AS incl_only_count,
      SUM(CASE WHEN gst_status = 'EXCL_ONLY' THEN 1 ELSE 0 END) AS excl_only_count,
      SUM(CASE WHEN gst_status = 'ASSUMED_INCL' THEN 1 ELSE 0 END) AS assumed_incl_count,
      SUM(CASE WHEN needs_verification = 1 THEN 1 ELSE 0 END) AS verification_count,
      SUM(CASE WHEN has_conflict = 1 THEN 1 ELSE 0 END) AS conflict_count
    FROM brokerage_records
    WHERE is_archived = 0
  `).get();

  const files = db.prepare(`
    SELECT id, amc_id, filename, filepath, file_type, file_size, status, error_message, records_extracted, extracted_at
    FROM source_files
    ORDER BY status DESC, filename ASC
  `).all();

  return {
    counters: {
      totalAmcs: formatted.length,
      availableAmcs,
      undealtAmcs,
      totalRecords: statsRow?.total_records || 0,
      inclGstCount: statsRow?.incl_gst_count || 0,
      exclGstCount: statsRow?.excl_gst_count || 0,
      bothCount: statsRow?.both_count || 0,
      inclOnlyCount: statsRow?.incl_only_count || 0,
      exclOnlyCount: statsRow?.excl_only_count || 0,
      assumedInclCount: statsRow?.assumed_incl_count || 0,
      verificationCount: statsRow?.verification_count || 0,
      conflictCount: statsRow?.conflict_count || 0,
      filesProcessed: files.filter((f) => f.status === 'PROCESSED').length,
      filesUnsupportedOrError: files.filter((f) => f.status !== 'PROCESSED').length,
    },
    amcs: formatted,
    sourceFiles: files,
    meta: {
      dataMonth: getMeta(db, 'data_month', ''),
      lastUpdatedAt: getMeta(db, 'last_updated_at', null),
      lastSyncStatus: getMeta(db, 'last_sync_status', null),
      // Past updates the admin chose to show on the main page
      liveQuarters: listPastQuarters(db).filter((q) => q.live).map(({ id, date }) => ({ id, date })),
    },
  };
}

// ---------- Quarterly updates ----------

export function getCurrentQuarter(db) {
  return db.prepare('SELECT id, date_label AS date FROM quarters ORDER BY id DESC LIMIT 1').get() || null;
}

/** Earlier quarterly updates, newest first. Added missed files are part of their quarter, not separate entries. */
export function listPastQuarters(db) {
  return db
    .prepare('SELECT id, date_label, is_live FROM quarters WHERE id < (SELECT MAX(id) FROM quarters) ORDER BY id DESC')
    .all()
    .map((q) => ({ id: q.id, date: q.date_label, live: Boolean(q.is_live) }));
}

export function setQuarterLive(db, quarterId, live) {
  if (!listPastQuarters(db).some((q) => q.id === quarterId)) return false;
  db.prepare('UPDATE quarters SET is_live = ? WHERE id = ?').run(live ? 1 : 0, quarterId);
  return true;
}

export function isDateTaken(db, dateLabel, { exceptCurrent = false } = {}) {
  const current = getCurrentQuarter(db);
  return db
    .prepare('SELECT id FROM quarters WHERE date_label = ?')
    .all(dateLabel)
    .some((q) => !(exceptCurrent && q.id === current?.id));
}

export function changeCurrentDate(db, dateLabel) {
  setMeta(db, 'data_month', dateLabel);
  db.prepare('UPDATE quarters SET date_label = ? WHERE id = (SELECT MAX(id) FROM quarters)').run(dateLabel);
}

/**
 * One row per scheme for the current update (quarter = null) or a past quarter.
 * A few files list rates for several periods (e.g. "Till Dec 2026" and "Jan 2027 Onwards"). Only the
 * one that applies on the update's date is shown.
 * The others are listed in row.periods, which the pages show behind an "i" icon.
 */
function loadSchemeRows(db, { quarter = null, amcId = null } = {}) {
  const updateDate = quarter ? quarter.date : getMeta(db, 'data_month', '');
  const rows = db.prepare(`
    SELECT r.*, a.slug AS amc_slug, a.name AS amc_name, a.short_name AS amc_short_name
    FROM brokerage_records r
    JOIN amcs a ON a.id = r.amc_id
    WHERE ${quarter ? 'r.is_archived = 2 AND r.quarter_id = ?' : 'r.is_archived = 0'}
      ${amcId ? 'AND r.amc_id = ?' : ''}
    ORDER BY r.scheme_name ASC, r.year_label ASC, r.id ASC
  `).all(...[quarter?.id, amcId].filter(Boolean));

  const byScheme = new Map();
  for (const row of rows) {
    const key = `${row.amc_slug}::${row.normalized_scheme}`;
    if (!byScheme.has(key)) byScheme.set(key, new Map());
    byScheme.get(key).set(`${row.year_label}|${row.effective_period}`, row);
  }

  const picked = new Map();
  for (const [key, periods] of byScheme) {
    const all = Array.from(periods.values());
    const chosen = pickForDate(all, updateDate);
    if (all.length > 1) chosen.periods = describePeriods(all, chosen);
    // With several periods the list above already shows the dates
    if (!chosen.periods && isPartOfQuarter(chosen.effective_period)) chosen.validPeriod = chosen.effective_period;
    picked.set(key, chosen);
  }
  return picked;
}

/** The rates per period, or null when every period has the same rates and nothing needs explaining. */
function describePeriods(rows, chosen) {
  const start = (r) => parsePeriod(r.effective_period)?.start || '';
  const sorted = [...rows].sort((a, b) => a.year_label.localeCompare(b.year_label) || start(a).localeCompare(start(b)));
  const periods = sorted.map((r) => ({
    label: r.effective_period || r.year_label,
    incl: `${r.rate_incl_gst_display || '—'}${r.incl_gst_assumed ? ' (ASSUMED)' : ''}`,
    excl: r.rate_excl_gst_display || '—',
    shown: r === chosen,
  }));
  if (new Set(periods.map((p) => `${p.incl}|${p.excl}`)).size === 1) return null;
  // Two years printed with the same period text would be impossible to tell apart
  if (new Set(periods.map((p) => p.label)).size < periods.length) {
    periods.forEach((p, i) => { p.label = sorted[i].year_label; });
  }
  return periods;
}

function toRates(row) {
  return {
    periods: row.periods || null,
    validPeriod: row.validPeriod || null,
    rateInclGst: row.rate_incl_gst,
    rateInclGstDisplay: row.rate_incl_gst_display || '—',
    rateExclGst: row.rate_excl_gst,
    rateExclGstDisplay: row.rate_excl_gst_display || '—',
    inclGstAssumed: Boolean(row.incl_gst_assumed),
    gstStatus: row.gst_status,
  };
}

/** Shown when a scheme is missing from an update. "—" is different: the file did not state that rate. */
const UNDEALT_RATES = {
  rateInclGst: null,
  rateInclGstDisplay: 'UNDEALT',
  rateExclGst: null,
  rateExclGstDisplay: 'UNDEALT',
  inclGstAssumed: false,
  gstStatus: 'UNDEALT',
};

/** Rates of every live past quarter for one scheme: { [quarterId]: rates } */
function pastRatesFor(liveRows, key) {
  return Object.fromEntries(liveRows.map(({ id, rows }) => [id, rows.has(key) ? toRates(rows.get(key)) : UNDEALT_RATES]));
}

/** Every scheme in the current update, plus those found only in a live past update (dealt = false). */
function listMainPageSchemes(currentRows, liveRows) {
  const all = new Map();
  for (const [key, row] of currentRows) all.set(key, { key, row, dealt: true });
  for (const { rows } of liveRows) {
    for (const [key, row] of rows) if (!all.has(key)) all.set(key, { key, row, dealt: false });
  }
  const list = Array.from(all.values());
  return liveRows.length ? list.sort((a, b) => a.row.scheme_name.localeCompare(b.row.scheme_name)) : list;
}

/** AMCs with something to show: dealt now, or present in a past update that is live. */
function openableAmcIds(db) {
  return new Set(db.prepare(`
    SELECT id FROM amcs WHERE has_source_file = 1
    UNION
    SELECT r.amc_id FROM brokerage_records r
    JOIN quarters q ON q.id = r.quarter_id AND q.is_live = 1
    WHERE r.is_archived = 2
  `).all().map((r) => r.id));
}

function loadLiveRows(db, amcId = null) {
  return listPastQuarters(db)
    .filter((q) => q.live)
    .map((q) => ({ id: q.id, date: q.date, rows: loadSchemeRows(db, { quarter: q, amcId }) }));
}

/** Everything the admin's Historical Data page needs about one past quarter. */
export function getPastQuarter(db, quarterId) {
  const quarter = listPastQuarters(db).find((q) => q.id === quarterId);
  if (!quarter) return null;
  const schemes = Array.from(loadSchemeRows(db, { quarter }), ([, row]) => ({
    id: `scheme:${row.amc_slug}:${row.normalized_scheme}`,
    name: row.scheme_name,
    category: row.category || '',
    fundTypes: deriveFundTypes(row.scheme_name, row.category),
    amcSlug: row.amc_slug,
    amcName: row.amc_name,
    rates: toRates(row),
  }));
  return { ...quarter, schemes };
}

export function getAmcPageData(db, slug) {
  const amc = db.prepare('SELECT id, slug, name, short_name, has_source_file, last_updated FROM amcs WHERE slug = ?').get(slug);
  if (!amc) return null;
  const liveRows = loadLiveRows(db, amc.id);
  if (!amc.has_source_file && !liveRows.some((q) => q.rows.size > 0)) {
    return { amc: { ...amc, status: 'UNDEALT' }, locked: true };
  }

  const tenures = new Set();
  const schemes = listMainPageSchemes(loadSchemeRows(db, { amcId: amc.id }), liveRows).map(({ key, row, dealt }) => {
    if (!dealt) {
      return {
        normalizedScheme: row.normalized_scheme,
        schemeName: row.scheme_name,
        category: row.category,
        hasConflict: false,
        needsVerification: false,
        rates: { ...UNDEALT_RATES, tenureRates: {}, tenureExclRates: {} },
        past: pastRatesFor(liveRows, key),
      };
    }
    const tenureRates = JSON.parse(row.tenure_rates_json || '{}');
    const tenureExclRates = JSON.parse(row.tenure_excl_rates_json || '{}');
    for (const k of [...Object.keys(tenureRates), ...Object.keys(tenureExclRates)]) tenures.add(k);
    return {
      normalizedScheme: row.normalized_scheme,
      schemeName: row.scheme_name,
      category: row.category,
      hasConflict: Boolean(row.has_conflict),
      needsVerification: Boolean(row.needs_verification),
      rates: {
        ...toRates(row),
        effectivePeriod: row.effective_period,
        tenureRates,
        tenureExclRates,
        gstReason: row.gst_reason,
        sourceFilename: row.source_filename,
        sourceLocation: row.source_location,
        notes: row.notes,
      },
      past: pastRatesFor(liveRows, key),
    };
  });

  const files = db.prepare(`
    SELECT filename, file_type, status, records_extracted, extracted_at
    FROM source_files
    WHERE id IN (SELECT source_file_id FROM brokerage_records WHERE amc_id = ? AND is_archived = 0)
    ORDER BY filename ASC
  `).all(amc.id);

  return {
    locked: false,
    amc: {
      id: amc.id,
      slug: amc.slug,
      name: amc.name,
      shortName: amc.short_name,
      status: amc.has_source_file ? 'AVAILABLE' : 'UNDEALT',
      updatedOn: getMeta(db, 'data_month', ''),
      totalSchemes: schemes.filter((s) => s.rates.gstStatus !== 'UNDEALT').length,
      schemesWithInclGst: schemes.filter((s) => s.rates.rateInclGst !== null).length,
      schemesWithExclGst: schemes.filter((s) => s.rates.rateExclGst !== null).length,
      tenureColumns: Array.from(tenures),
    },
    liveQuarters: liveRows.map(({ id, date }) => ({ id, date })),
    schemes,
    files,
  };
}

const FUND_TYPE_RULES = [
  { label: 'Large & Mid Cap', re: /\blarge\s*(?:&|and)\s*mid\s*cap\b/i },
  { label: 'Large Cap', re: /\blarge\s*cap\b|\bbluechip\b/i },
  { label: 'Mid Cap', re: /\bmid\s*cap\b/i },
  { label: 'Small Cap', re: /\bsmall\s*cap\b/i },
  { label: 'Flexi Cap', re: /\bflexi\s*cap\b|\bflexicap\b/i },
  { label: 'Multi Cap', re: /\bmulti\s*cap\b|\bmulticap\b/i },
  { label: 'ELSS / Tax Saver', re: /\belss\b|\btax\s*saver\b|\btax\s*plan\b|\b80c\b/i },
  { label: 'Focused Fund', re: /\bfocused\b|\bfocussed\b/i },
  { label: 'Value / Contra', re: /\bvalue\s*fund\b|\bcontra\b/i },
  { label: 'Dividend Yield', re: /\bdividend\s*yield\b/i },
  { label: 'Balanced Advantage', re: /\bbalanced\s*advantage\b|\bdynamic\s*asset\s*allocation\b/i },
  { label: 'Aggressive Hybrid', re: /\baggressive\s*hybrid\b/i },
  { label: 'Conservative Hybrid', re: /\bconservative\s*hybrid\b|\bdebt\s*hybrid\b/i },
  { label: 'Balanced Hybrid', re: /\bbalanced\s*hybrid\b/i },
  { label: 'Multi Asset Allocation', re: /\bmulti[\s-]*asset\b/i },
  { label: 'Equity Savings', re: /\bequity\s*savings\b/i },
  { label: 'Arbitrage Fund', re: /\barbitrage\b/i },
  { label: 'Index Fund', re: /\bindex\b|\bnifty\b|\bsensex\b|\bsdl\b|\bcrisil\b/i },
  { label: 'Liquid Fund', re: /\bliquid\b/i },
  { label: 'Overnight Fund', re: /\bovernight\b/i },
  { label: 'Money Market', re: /\bmoney\s*market\b/i },
  { label: 'Ultra Short / Low Duration', re: /\bultra\s*short\b|\blow\s*duration\b/i },
  { label: 'Short / Medium / Long Duration', re: /\bshort\s*(?:term|duration)\b|\bmedium\s*(?:term|duration|to\s*long)\b|\blong\s*(?:term|duration)\b/i },
  { label: 'Corporate Bond', re: /\bcorporate\s*bond\b/i },
  { label: 'Credit Risk', re: /\bcredit\s*risk\b/i },
  { label: 'Banking & PSU Debt', re: /\bbanking\s*(?:&|and)\s*psu\b/i },
  { label: 'Dynamic Bond', re: /\bdynamic\s*(?:bond|term)\b/i },
  { label: 'Gilt Fund', re: /\bgilt\b|\bg[\s-]*sec\b/i },
  { label: 'Floater Fund', re: /\bfloat(?:er|ing)\b/i },
  { label: 'Gold / Silver FoF', re: /\bgold\b|\bsilver\b/i },
  { label: 'Fund of Funds (FoF)', re: /\bfof\b|\bfund\s*of\s*funds?\b|\bomni\b/i },
  { label: 'International / Global', re: /\bglobal\b|\binternational\b|\bus\s*(?:equity|bluechip|specific|treasury|value|technology)\b|\basian\b|\bchina\b|\beurope\b|\bjapan\b|\btaiwan\b|\basean\b|\bemerging\s*markets\b/i },
  { label: 'Sectoral / Thematic', re: /\bsector(?:al)?\b|\bthematic\b|\bbanking\s*(?:&|and)\s*financial\b|\bpharma\b|\bhealthcare\b|\btechnology\b|\bit\s*fund\b|\bconsumption\b|\binfrastructure\b|\bpsu\b|\bmnc\b|\bmanufacturing\b|\benergy\b|\bbusiness\s*cycle\b|\binnovation\b|\besg\b|\bmomentum\b|\bquality\b|\bservices\b|\btransportation\b|\bautomotive\b|\bdefence\b|\bhousing\b|\brural\b|\bconglomerate\b|\bcommodities\b|\bdigital\b|\bspecial\s*opportunities\b|\bfmcg\b|\btourism\b|\bcapital\s*markets\b|\bquantamental\b|\bpioneer\b/i },
  { label: 'Solution Oriented / Retirement', re: /\bretirement\b|\bchildren\b|\bbal\s*bhavishya\b|\blife\s*cycle\b|\bsolution\b/i },
  { label: 'Specialized Investment Fund (SIF)', re: /\bsif\b|\bisif\b|\blong[\s-]*short\b|\bmagnum\b/i },
];

function deriveFundTypes(schemeName, rawCategory) {
  const types = new Set();
  const s = `${schemeName || ''}`;
  const c = `${rawCategory || ''}`
    .replace(/^[a-f]\s*-\s*/i, '')
    .replace(/[:*]+$/g, '')
    .replace(/\bscheme\s*name\b/gi, '')
    .trim();

  // Specific scheme-level fund types
  for (const rule of FUND_TYPE_RULES) {
    if (rule.re.test(s)) {
      // Avoid matching "Large & Mid Cap" as also "Large Cap" or "Mid Cap" unless standalone
      if ((rule.label === 'Large Cap' || rule.label === 'Mid Cap') && /\blarge\s*(?:&|and)\s*mid\s*cap\b/i.test(s)) {
        continue;
      }
      types.add(rule.label);
    }
  }

  // Broad asset class from rawCategory or scheme characteristics
  if (/\bequity\b/i.test(c)) types.add('Equity');
  if (/\bhybrid\b/i.test(c)) types.add('Hybrid');
  if (/\b(debt|fixed\s*income|ust\s*pack)\b/i.test(c)) types.add('Debt / Fixed Income');
  if (/\belss\b|\b80c\b/i.test(c)) types.add('ELSS / Tax Saver');
  if (/\bindex\b/i.test(c)) types.add('Index Fund');
  if (/\bfof\b|\bfund\s*of\s*funds?\b/i.test(c)) types.add('Fund of Funds (FoF)');
  if (/\bliquid\b|\bcash\b/i.test(c)) types.add('Liquid Fund');
  if (/\barbitrage\b/i.test(c)) types.add('Arbitrage Fund');
  if (/\bmoney\s*market\b/i.test(c)) types.add('Money Market');
  if (/\bsolution\b|\bretirement\b|\bgoal\s*based\b|\blife\s*cycle\b/i.test(c)) types.add('Solution Oriented / Retirement');
  if (/\bisif\b|\bsif\b/i.test(c)) types.add('Specialized Investment Fund (SIF)');
  if (/\binternational\b/i.test(c)) types.add('International / Global');

  // If rawCategory is concise and not already covered, keep a clean title-cased category too
  if (c && !/equity\s*schemes\/hybrid|other\s*schemes|active\s*funds|passive\s*funds/i.test(c) && types.size === 0) {
    types.add(c);
  }

  return Array.from(types);
}

export function getGlobalSearchIndex(db) {
  const openable = openableAmcIds(db);
  const amcs = db.prepare(`
    SELECT id, slug, name, short_name, aliases, has_source_file
    FROM amcs
    ORDER BY name ASC
  `).all().map((a) => ({
    type: 'AMC',
    id: `amc:${a.slug}`,
    slug: a.slug,
    name: a.name,
    shortName: a.short_name,
    aliases: JSON.parse(a.aliases || '[]').join(' '),
    hasSourceFile: Boolean(a.has_source_file),
    canOpen: openable.has(a.id),
    status: a.has_source_file ? 'AVAILABLE' : 'UNDEALT',
  }));

  const liveRows = loadLiveRows(db);
  const fundTypeCounts = new Map();
  const schemes = listMainPageSchemes(loadSchemeRows(db), liveRows).map(({ key, row, dealt }) => {
    const fundTypes = deriveFundTypes(row.scheme_name, row.category);
    for (const ft of fundTypes) fundTypeCounts.set(ft, (fundTypeCounts.get(ft) || 0) + 1);
    return {
      type: 'SCHEME',
      id: `scheme:${row.amc_slug}:${row.normalized_scheme}`,
      name: row.scheme_name,
      normalizedScheme: row.normalized_scheme,
      category: row.category || '',
      fundTypes,
      amcSlug: row.amc_slug,
      amcName: row.amc_name,
      amcShortName: row.amc_short_name,
      rates: dealt ? toRates(row) : UNDEALT_RATES,
      past: pastRatesFor(liveRows, key),
    };
  });

  const fundTypes = Array.from(fundTypeCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    amcs,
    schemes,
    fundTypes,
  };
}

export async function runInitialSourceExtraction(db, sourceDir = DEFAULT_SOURCE_DIR) {
  seedAmcDirectory(db);
  const allFiles = walkFiles(sourceDir);
  const nowIso = new Date().toISOString();

  db.exec('DELETE FROM brokerage_records; DELETE FROM quarters; DELETE FROM source_files; UPDATE amcs SET has_source_file = 0, last_updated = NULL;');

  const insertFile = db.prepare(`
    INSERT INTO source_files (amc_id, filename, filepath, file_type, file_size, file_hash, status, error_message, records_extracted, extracted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertRecord = db.prepare(`
    INSERT INTO brokerage_records (
      amc_id, source_file_id, scheme_name, normalized_scheme, category,
      year_label, year_type, effective_period,
      rate_incl_gst, rate_incl_gst_display, rate_excl_gst, rate_excl_gst_display, incl_gst_assumed,
      tenure_rates_json, tenure_excl_rates_json, gst_status, gst_reason,
      needs_verification, verification_reason, is_duplicate, has_conflict, conflict_details,
      source_filename, source_location, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const markAmcAvailable = db.prepare(`UPDATE amcs SET has_source_file = 1, last_updated = ? WHERE id = ?`);

  const report = {
    filesFound: allFiles.length,
    filesProcessed: 0,
    unsupportedOrFailedFiles: [],
    amcsIdentified: new Set(),
    recordsInserted: 0,
  };

  for (const filepath of allFiles) {
    const res = await extractSingleFile(db, filepath);
    const amcId = res.amc ? res.amc.id : null;

    const fileResult = insertFile.run(
      amcId,
      res.filename,
      res.filepath,
      res.fileType,
      res.fileSize,
      res.fileHash,
      res.status,
      res.errorMessage,
      res.records.length,
      nowIso
    );
    const sourceFileId = Number(fileResult.lastInsertRowid);

    if (res.status !== 'PROCESSED') {
      report.unsupportedOrFailedFiles.push({
        filename: res.filename,
        filepath: res.filepath,
        status: res.status,
        reason: res.errorMessage,
      });
      continue;
    }

    report.filesProcessed++;
    if (amcId) {
      report.amcsIdentified.add(res.amc.name);
      markAmcAvailable.run(nowIso, amcId);

      for (const rec of res.records) {
        insertRecord.run(
          amcId,
          sourceFileId,
          rec.schemeName,
          rec.normalizedScheme,
          rec.category,
          rec.yearLabel,
          rec.yearType,
          rec.effectivePeriod,
          rec.rateInclGst,
          rec.rateInclGstDisplay,
          rec.rateExclGst,
          rec.rateExclGstDisplay,
          rec.inclGstAssumed || 0,
          rec.tenureRatesJson,
          rec.tenureExclRatesJson || '{}',
          rec.gstStatus,
          rec.gstReason,
          rec.needsVerification,
          rec.verificationReason,
          rec.isDuplicate,
          rec.hasConflict,
          rec.conflictDetails,
          rec.sourceFilename,
          rec.sourceLocation,
          rec.notes,
          nowIso
        );
        report.recordsInserted++;
      }
    }
  }

  db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('last_full_scan', ?)`).run(nowIso);

  return {
    ...report,
    amcsIdentified: Array.from(report.amcsIdentified),
  };
}

export function getFlaggedRecords(db) {
  return db.prepare(`
    SELECT r.*, a.name AS amc_name, a.slug AS amc_slug
    FROM brokerage_records r
    JOIN amcs a ON a.id = r.amc_id
    WHERE r.is_archived = 0 AND (r.needs_verification = 1 OR r.has_conflict = 1)
    ORDER BY r.has_conflict DESC, r.needs_verification DESC, a.name ASC, r.scheme_name ASC
  `).all();
}

export function resolveFlaggedRecord(db, recordId, { action, verifiedRateDisplay = null, note = null }) {
  const rec = db.prepare(`SELECT * FROM brokerage_records WHERE id = ?`).get(recordId);
  if (!rec) throw new Error('Record not found');

  const nowIso = new Date().toISOString();
  if (action === 'verify_explicit_rate') {
    const clean = String(verifiedRateDisplay || '').trim();
    const match = clean.match(/^([+-]?\d+(?:\.\d+)?)\s*%?$/);
    if (!match) throw new Error('Invalid explicit percentage format');
    const numeric = Number.parseFloat(match[1]);
    const display = `${match[1]}%`;
    db.prepare(`
      UPDATE brokerage_records
      SET rate_incl_gst = ?, rate_incl_gst_display = ?, gst_status = CASE WHEN rate_excl_gst IS NOT NULL THEN 'BOTH' ELSE 'INCL_ONLY' END,
          incl_gst_assumed = 0, needs_verification = 0, has_conflict = 0,
          notes = COALESCE(notes || ' | ', '') || ?, updated_at = ?
      WHERE id = ?
    `).run(numeric, display, note || 'Manually verified against source document', nowIso, recordId);
  } else if (action === 'dismiss_flag') {
    db.prepare(`
      UPDATE brokerage_records
      SET needs_verification = 0, has_conflict = 0, updated_at = ?
      WHERE id = ?
    `).run(nowIso, recordId);
  } else {
    throw new Error('Unknown resolution action');
  }

  return db.prepare(`SELECT * FROM brokerage_records WHERE id = ?`).get(recordId);
}

export function recordSyncLog(db, entry) {
  const info = db.prepare(`
    INSERT INTO sync_logs (
      trigger_type, data_month, status, files_checked, files_new_or_changed,
      records_inserted, records_archived, records_skipped, flagged_count, error_count,
      email_status, summary_message, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.triggerType || 'CLOUD_SYNC',
    entry.dataMonth || null,
    entry.status || 'SUCCESS',
    entry.filesChecked || 0,
    entry.filesNewOrChanged || 0,
    entry.recordsInserted || 0,
    entry.recordsArchived || 0,
    entry.recordsSkipped || 0,
    entry.flaggedCount || 0,
    entry.errorCount || 0,
    entry.emailStatus || 'SKIPPED',
    entry.summaryMessage || '',
    JSON.stringify(entry.details || {}),
    entry.createdAt || new Date().toISOString()
  );
  return Number(info.lastInsertRowid);
}

export function listSyncLogs(db, limit = 20) {
  const rows = db.prepare(`SELECT * FROM sync_logs ORDER BY id DESC LIMIT ?`).all(limit);
  return rows.map((r) => ({
    id: r.id,
    triggerType: r.trigger_type,
    dataMonth: r.data_month,
    status: r.status,
    filesChecked: r.files_checked,
    filesNewOrChanged: r.files_new_or_changed,
    recordsInserted: r.records_inserted,
    recordsArchived: r.records_archived,
    recordsSkipped: r.records_skipped,
    flaggedCount: r.flagged_count,
    errorCount: r.error_count,
    emailStatus: r.email_status,
    summaryMessage: r.summary_message,
    details: JSON.parse(r.details_json || '{}'),
    createdAt: r.created_at,
  }));
}

/**
 * Publish the admin's uploaded files straight to everyone.
 * All files are read first; the database is then changed in a single transaction, so users
 * see either the complete old data or the complete new data, never something in between.
 *
 * The admin chooses the mode; the date is only displayed.
 * 'new'  starts a new quarter. The previous one moves to Historical Data, AMCs without a file
 *        become UNDEALT, and the main page goes back to showing only the new update.
 * 'redo' replaces the current quarter after a mistake. The mistaken data does not enter history.
 * 'add'  adds missed files to the current quarter and leaves other AMCs alone.
 */
export const UPDATE_MODES = ['new', 'redo', 'add'];

export async function publishFiles(db, fileItems, { dataMonth, mode }) {
  if (!UPDATE_MODES.includes(mode)) throw new Error('Unknown update mode');
  // A file that does not state its year belongs to the year the admin filled in
  const fallbackYear = dataMonth.match(/\b20\d{2}\b/)?.[0];
  const extracted = [];
  for (const item of fileItems) {
    extracted.push({ item, res: await extractSingleFile(db, item.tempPath, item.originalFilename, fallbackYear) });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const result = applyExtractedFiles(db, extracted, dataMonth, mode);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function applyExtractedFiles(db, extracted, dataMonth, mode) {
  const nowIso = new Date().toISOString();
  const createsQuarter = mode === 'new' || !getCurrentQuarter(db);
  const quarterId = createsQuarter
    ? Number(db.prepare('INSERT INTO quarters (date_label, created_at) VALUES (?, ?)').run(dataMonth, nowIso).lastInsertRowid)
    : getCurrentQuarter(db).id;
  const lastOldId = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM brokerage_records').get().id;

  const upsertFile = db.prepare(`
    INSERT INTO source_files (amc_id, filename, filepath, file_type, file_size, file_hash, status, error_message, records_extracted, extracted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(filepath) DO UPDATE SET
      amc_id = excluded.amc_id,
      filename = excluded.filename,
      file_type = excluded.file_type,
      file_size = excluded.file_size,
      file_hash = excluded.file_hash,
      status = excluded.status,
      error_message = excluded.error_message,
      records_extracted = excluded.records_extracted,
      extracted_at = excluded.extracted_at
    RETURNING id
  `);

  // Rows of this same quarter are replaced (1); rows of the previous quarter become history (2)
  const retire = 'UPDATE brokerage_records SET is_archived = CASE WHEN quarter_id = ? THEN 1 ELSE 2 END WHERE is_archived = 0';
  // Rows from this same upload stay when they are for another period of the year
  const retireSameScheme = db.prepare(`${retire} AND amc_id = ? AND normalized_scheme = ? AND year_label = ? AND (id <= ? OR effective_period IS ?)`);
  const retireEarlierCopy = db.prepare(`${retire} AND source_file_id = ? AND id <= ?`);
  const retireAllOld = db.prepare(`${retire} AND id <= ?`);

  const insertRecord = db.prepare(`
    INSERT INTO brokerage_records (
      quarter_id, amc_id, source_file_id, scheme_name, normalized_scheme, category,
      year_label, year_type, effective_period,
      rate_incl_gst, rate_incl_gst_display, rate_excl_gst, rate_excl_gst_display, incl_gst_assumed,
      tenure_rates_json, tenure_excl_rates_json, gst_status, gst_reason,
      needs_verification, verification_reason,
      is_duplicate, has_conflict, conflict_details, source_filename, source_location, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const markAmc = db.prepare('UPDATE amcs SET has_source_file = 1, last_updated = ? WHERE id = ?');

  let inserted = 0;
  let archived = 0;
  let flaggedCount = 0;
  let errorCount = 0;
  const fileResults = [];
  const publishedAmcIds = new Set();

  for (const { item, res } of extracted) {
    // A readable file with no rates in it must be reported, not counted as a success
    if (res.status === 'PROCESSED' && res.records.length === 0) {
      res.status = 'ERROR';
      res.errorMessage = 'No brokerage rates could be read from this file.';
    } else if (res.status === 'PROCESSED' && !res.amc) {
      res.status = 'ERROR';
      res.errorMessage = 'Could not tell which AMC this file belongs to. Put the AMC name in the file name and upload it again.';
    }
    const amcId = res.amc?.id || null;

    const sourceFileId = upsertFile.get(
      amcId,
      res.filename,
      `upload://${quarterId}/${item.originalFilename}`,
      res.fileType,
      res.fileSize,
      res.fileHash,
      res.status,
      res.errorMessage,
      res.records.length,
      nowIso
    ).id;

    if (res.status !== 'PROCESSED') {
      errorCount++;
      fileResults.push({
        filename: res.filename,
        status: res.status,
        amcName: null,
        recordsInserted: 0,
        errorMessage: res.errorMessage,
      });
      continue;
    }

    // Re-sending a corrected file under the same name replaces everything the earlier copy published
    archived += Number(retireEarlierCopy.run(quarterId, sourceFileId, lastOldId).changes);

    for (const rec of res.records) {
      archived += Number(retireSameScheme.run(quarterId, amcId, rec.normalizedScheme, rec.yearLabel, lastOldId, rec.effectivePeriod ?? null).changes);
      if (rec.needsVerification || rec.hasConflict) flaggedCount++;

      insertRecord.run(
        quarterId,
        amcId,
        sourceFileId,
        rec.schemeName,
        rec.normalizedScheme,
        rec.category,
        rec.yearLabel,
        rec.yearType,
        rec.effectivePeriod,
        rec.rateInclGst,
        rec.rateInclGstDisplay,
        rec.rateExclGst,
        rec.rateExclGstDisplay,
        rec.inclGstAssumed || 0,
        rec.tenureRatesJson,
        rec.tenureExclRatesJson || '{}',
        rec.gstStatus,
        rec.gstReason,
        rec.needsVerification,
        rec.verificationReason,
        rec.isDuplicate || 0,
        rec.hasConflict || 0,
        rec.conflictDetails || null,
        rec.sourceFilename,
        rec.sourceLocation,
        rec.notes,
        nowIso
      );
      inserted++;
    }

    markAmc.run(nowIso, amcId);
    publishedAmcIds.add(amcId);
    fileResults.push({
      filename: res.filename,
      status: 'PROCESSED',
      amcName: res.amc.name,
      recordsInserted: res.records.length,
      errorMessage: null,
    });
  }

  const newlyUndealt = [];
  if (inserted === 0) {
    // Nothing usable: leave the current quarter, its date and the history exactly as they were
    if (createsQuarter) db.prepare('DELETE FROM quarters WHERE id = ?').run(quarterId);
  } else {
    if (mode !== 'add') {
      archived += Number(retireAllOld.run(quarterId, lastOldId).changes);
      const markUndealt = db.prepare('UPDATE amcs SET has_source_file = 0 WHERE id = ?');
      for (const amc of db.prepare('SELECT id, name FROM amcs WHERE has_source_file = 1 ORDER BY name').all()) {
        if (publishedAmcIds.has(amc.id)) continue;
        markUndealt.run(amc.id);
        newlyUndealt.push(amc.name);
      }
      db.prepare('UPDATE quarters SET date_label = ? WHERE id = ?').run(dataMonth, quarterId);
    }
    if (mode === 'new') db.prepare('UPDATE quarters SET is_live = 0').run();
    setMeta(db, 'data_month', dataMonth);
    setMeta(db, 'last_updated_at', nowIso);
  }

  return { inserted, archived, flaggedCount, errorCount, fileResults, newlyUndealt, updatedAt: nowIso };
}
