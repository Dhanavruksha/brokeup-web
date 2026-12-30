import XLSX from 'xlsx';
import { GST_CLASS, classifyRateColumnHeader, isGstComponentHeader, parseExactPercentage, normalizeSchemeName } from './gstRules.js';
import { extractPeriodAndYear, extractYearFromHeaderLabel } from './yearExtractor.js';
import { parsePeriod, parseRowPeriod, rowPeriodLabel, groupColumnsByPeriod } from './periods.js';

const SCHEME_COL_RE = /\b(scheme\s*name|name\s*of\s*(?:the\s*)?(?:scheme|fund)|fund\s*name|scheme|product)\b/i;
const CATEGORY_COL_RE = /\b(category|asset\s*class|fund\s*positioning|class)\b/i;
const YEAR_COL_RE = /^(?:year|financial\s*year|fy|period)$/i;

/** Text of a From / To date cell; Excel stores real dates as day numbers. */
function dateText(cell) {
  if (typeof cell !== 'number') return String(cell || '').trim();
  const d = XLSX.SSF.parse_date_code(cell);
  return d ? `${d.d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.m - 1]}-${d.y}` : '';
}

export function parseSpreadsheetFile(filepath, filename, fallbackYear) {
  const isCsv = filename.toLowerCase().endsWith('.csv');
  const workbook = XLSX.readFile(filepath, { cellDates: false, raw: isCsv });
  const records = [];
  const fullTextParts = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows || rows.length === 0) continue;

    // Collect top text for period/AMC detection
    const topText = rows.slice(0, 12).map((r) => r.join(' ')).join('\n');
    fullTextParts.push(topText);
    const sheetPeriod = extractPeriodAndYear(topText, filename, fallbackYear);
    const isBps = /\bin\s*bps\b/i.test(topText);
    const docExplicitlyExclGst = /exclusive\s*of\s*(?:gst|all\s*taxes)|excluding\s*gst/i.test(topText);
    const docHasInclSection = /including\s*gst|incl\.?\s*gst|with\s*gst/i.test(topText);

    // Locate header row (first row containing a Scheme Name column)
    let headerIdx = -1;
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const cells = rows[r].map((c) => String(c || '').trim());
      if (cells.some((c) => SCHEME_COL_RE.test(c))) {
        headerIdx = r;
        break;
      }
    }
    if (headerIdx === -1) continue;

    // Combine optional stacked header row immediately above headerIdx (if it has group labels)
    const prevRow = headerIdx > 0 ? rows[headerIdx - 1].map((c) => String(c || '').trim()) : [];
    const curRow = rows[headerIdx].map((c) => String(c || '').trim());
    const hasGroupPrevRow = prevRow.some((c) => /gst|commission|brokerage|trail|20\d{2}|fy/i.test(c)) && !prevRow.some((c) => SCHEME_COL_RE.test(c));

    // Forward-fill merged horizontal cells in prevRow
    const filledPrev = [];
    let lastGroup = '';
    for (let c = 0; c < curRow.length; c++) {
      if (hasGroupPrevRow && prevRow[c]) lastGroup = prevRow[c];
      filledPrev[c] = hasGroupPrevRow ? lastGroup : '';
    }

    const schemeColIdx = curRow.findIndex((c) => SCHEME_COL_RE.test(c));
    const categoryColIdx = curRow.findIndex((c) => CATEGORY_COL_RE.test(c));
    const yearColIdx = curRow.findIndex((c) => YEAR_COL_RE.test(c));

    const fromColIdx = curRow.findIndex((c) => /^(?:from\s*date|from)$/i.test(c));
    const toColIdx = curRow.findIndex((c) => /^(?:to\s*date|to)$/i.test(c));

    // Identify rate columns
    const candidateCols = [];
    for (let c = 0; c < curRow.length; c++) {
      if ([schemeColIdx, categoryColIdx, yearColIdx, fromColIdx, toColIdx].includes(c)) continue;
      const combinedHeader = [filledPrev[c], curRow[c]].filter(Boolean).join(' | ');
      if (!combinedHeader) continue;
      if (/^(exit\s*load|benchmark|arn|sr\.?\s*no|s\.?\s*no|remarks|from\s*date|to\s*date|aum)$/i.test(curRow[c])) continue;
      candidateCols.push({ idx: c, combinedHeader, leafHeader: curRow[c], groupHeader: filledPrev[c] });
    }

    const tableHasGstComponentCol = candidateCols.some((c) => isGstComponentHeader(c.combinedHeader));
    const rateCols = candidateCols.map((c) => ({
      ...c,
      gstClass: classifyRateColumnHeader(c.combinedHeader, { docExplicitlyExclGst, docHasInclSection, tableHasGstComponentCol }),
      headerPeriod: parsePeriod(c.groupHeader) || parsePeriod(c.leafHeader),
      headerYear: extractYearFromHeaderLabel(c.groupHeader) || extractYearFromHeaderLabel(c.leafHeader),
    }));
    for (const col of rateCols) {
      if (!col.headerYear && col.headerPeriod) col.headerYear = { yearLabel: col.headerPeriod.year, yearType: 'CALENDAR' };
    }

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const schemeName = String(row[schemeColIdx] || '').trim();
      if (!schemeName || schemeName.length < 3) continue;
      if (/^(total|note|terms|disclaimer|arn)/i.test(schemeName)) break;

      const rowYearRaw = yearColIdx >= 0 ? String(row[yearColIdx] || '').trim() : '';
      const rowPeriod = fromColIdx >= 0 && toColIdx >= 0
        ? parseRowPeriod(`${dateText(row[fromColIdx])} to ${dateText(row[toColIdx])}`)
        : parsePeriod(rowYearRaw);
      const rowYearInfo = (rowYearRaw && extractYearFromHeaderLabel(rowYearRaw)) || (rowPeriod && { yearLabel: rowPeriod.year, yearType: 'CALENDAR' });
      const category = categoryColIdx >= 0 ? String(row[categoryColIdx] || '').trim() || null : null;

      // Group rateCols by year and period
      const rowInfo = { ...sheetPeriod, ...rowYearInfo, effectivePeriod: rowPeriodLabel(rowPeriod, rowYearInfo?.yearLabel || sheetPeriod.effectivePeriod) };
      const usable = rateCols.filter((c) => c.gstClass !== GST_CLASS.GST_COMPONENT_ONLY && c.gstClass !== GST_CLASS.CUMULATIVE_PAYOUT);

      for (const { yearLabel, yearType, effectivePeriod, cols } of groupColumnsByPeriod(usable, rowInfo)) {
        const gIncl = cols.filter((c) => c.gstClass === GST_CLASS.INCL_GST);
        const gExcl = cols.filter((c) => c.gstClass === GST_CLASS.EXCL_GST);
        const gAssumedIncl = cols.filter((c) => c.gstClass === GST_CLASS.UNMENTIONED_ASSUMED_INCL);

        const tenureInclRates = {};
        const tenureExclRates = {};
        let primaryInclNumeric = null;
        let primaryInclDisplay = '—';
        let primaryExclNumeric = null;
        let primaryExclDisplay = '—';
        let inclGstAssumed = 0;
        let gstStatus = 'EXCL_ONLY';
        let gstReason = null;

        for (const col of gIncl) {
          const parsed = parseExactPercentage(row[col.idx], isBps);
          if (parsed) {
            tenureInclRates[col.leafHeader || col.combinedHeader] = parsed.display;
            if (primaryInclNumeric === null) {
              primaryInclNumeric = parsed.numeric;
              primaryInclDisplay = parsed.display;
            }
          }
        }
        for (const col of gExcl) {
          const parsed = parseExactPercentage(row[col.idx], isBps);
          if (parsed) {
            tenureExclRates[col.leafHeader || col.combinedHeader] = parsed.display;
            if (primaryExclNumeric === null) {
              primaryExclNumeric = parsed.numeric;
              primaryExclDisplay = parsed.display;
            }
          }
        }
        if (gIncl.length === 0 && gExcl.length === 0 && gAssumedIncl.length > 0) {
          for (const col of gAssumedIncl) {
            const parsed = parseExactPercentage(row[col.idx], isBps);
            if (parsed) {
              tenureInclRates[col.leafHeader || col.combinedHeader] = parsed.display;
              if (primaryInclNumeric === null) {
                primaryInclNumeric = parsed.numeric;
                primaryInclDisplay = parsed.display;
              }
            }
          }
          if (primaryInclNumeric !== null) inclGstAssumed = 1;
        }

        if (primaryInclNumeric === null && primaryExclNumeric === null) continue;

        if (primaryInclNumeric !== null && primaryExclNumeric !== null) {
          gstStatus = 'BOTH';
          gstReason = 'Both GST-inclusive and GST-exclusive percentages explicitly provided in source.';
        } else if (primaryInclNumeric !== null && inclGstAssumed === 1) {
          gstStatus = 'ASSUMED_INCL';
          gstReason = 'GST status not mentioned in spreadsheet; assumed GST-inclusive (INCL. GST ASSUMED).';
        } else if (primaryInclNumeric !== null) {
          gstStatus = 'INCL_ONLY';
          gstReason = 'Only GST-inclusive percentage explicitly provided in source.';
        } else {
          gstStatus = 'EXCL_ONLY';
          gstReason = 'Only GST-exclusive percentage explicitly provided in source.';
        }

        records.push({
          schemeName,
          normalizedScheme: normalizeSchemeName(schemeName),
          category,
          yearLabel,
          yearType,
          effectivePeriod,
          rateInclGst: primaryInclNumeric,
          rateInclGstDisplay: primaryInclDisplay,
          rateExclGst: primaryExclNumeric,
          rateExclGstDisplay: primaryExclDisplay,
          inclGstAssumed,
          tenureRatesJson: JSON.stringify(tenureInclRates),
          tenureExclRatesJson: JSON.stringify(tenureExclRates),
          gstStatus,
          gstReason,
          needsVerification: 0,
          verificationReason: null,
          sourceFilename: filename,
          sourceLocation: `Sheet '${sheetName}', Row ${r + 1}`,
          notes: isBps ? 'Source values reported in bps.' : null,
        });
      }
    }
  }

  return {
    fullText: fullTextParts.join('\n'),
    records,
  };
}
