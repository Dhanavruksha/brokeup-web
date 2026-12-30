import fs from 'node:fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { GST_CLASS, classifyRateColumnHeader, isGstComponentHeader, parseExactPercentage, normalizeSchemeName } from './gstRules.js';
import { extractPeriodAndYear, extractYearFromHeaderLabel } from './yearExtractor.js';
import { parsePeriod, parseRowPeriod, rowPeriodLabel, groupColumnsByPeriod } from './periods.js';

const SCHEME_HEADER_RE = /\b(scheme\s*name|name\s*of\s*(?:the\s*)?(?:scheme|fund)|type\s*of\s*brokerage|fund\s*type,?\s*fund\s*name|scheme|product)\b/i;
const NON_RATE_COL_RE = /\b(benchmark|from\s*date|to\s*date|exit\s*load|closing\s*aum|investment\s*period|amount\s*slab|tran\.?\s*type|rate\s*type|all\s*assets|product\s*details|remarks|fund\s*positioning|sebi\s*scheme\s*categorization|proposed\s*category|asset\s*class|category|class)\b/i;

const TITLE_ITEM_RE = /(brokerage\s*structure|commission\s*structure|distribution\s*remuneration|revenue\s*structure|ongoing\s*brokerage|mutual\s*fund\s*distributors|brokerage\s*rates|validity\s*period|for\s+the\s+(?:investment\s+)?period|period\s*[:-]|downloaded\s*on|generation\s*date|arn[\s:-]*\d+|private\s*&?\s*confidential|active\s*funds|passive\s*funds|18\)\s*illustration|category\s*classification|only\s*for\s*select\s*mfd|data\s*classification|superior|\(lumpsum)/i;

const SECTION_STOP_RE = /^(terms\s*(?:&|and)\s*conditions|notes\s*:|general\s*terms|brokerage\s*notes|note\s*1\s*-|applicable\s*arn|b30\s*investment\s*structure|exit\s*load\s*for|investment\s*mode\s+commission|equity\s*exit\s*load\s*:)/i;

const CATEGORY_ONLY_VALUES = new Set([
  'equity', 'equity fund', 'equity funds', 'equity schemes', 'equity funds - long only', 'equity funds - index',
  'hybrid', 'hybrid fund', 'hybrid funds', 'hybrid schemes', 'hybrid - low volatility funds',
  'debt', 'debt fund', 'debt funds', 'debt schemes', 'other debt', 'fixed income', 'fixed income funds', 'fixed income funds - index',
  'liquid', 'liquid & debt', 'liquid funds', 'liquid plus funds', 'liquid/ultra liquid', 'cash', 'money market', 'money market funds',
  'index', 'index fund', 'index funds', 'index schemes', 'index & fof', 'others - equity index', 'others - debt index',
  'fof', 'fund of funds', 'fund of fund', 'fund of fund & etf', 'others - fof', 'fof schemes', 'international fof', 'international fund of funds', 'international funds',
  'elss', 'elss funds', 'section 80c funds', 'b - section 80c funds', 'solution oriented', 'solution oriented schemes', 'solution oriented funds', 'solutions', 'goal based',
  'retirement', 'retirement savings scheme', 'arbitrage', 'arbitrage fund', 'arbitrage funds', 'arbitrage scheme / index scheme',
  'thematic', 'equity oriented', 'overnight', 'gilt', 'sif', 'isif schemes', 'life cycle schmes', 'life cycle schemes',
  'other schemes', 'income/debt oriented schemes', 'equity schemes/hybrid schemes /elss schemes/fund of fund',
  'equity scheme name', 'hybrid scheme name', 'fixed income scheme name', 'active funds', 'passive funds',
  'equity and hybrid schemes', 'ust pack',
]);

function normalizeText(s) {
  return (s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function isCategoryHeaderText(str) {
  const clean = normalizeText(str).toLowerCase().replace(/[–—]/g, '-').replace(/[:*$]+$/, '').trim();
  if (CATEGORY_ONLY_VALUES.has(clean)) return true;
  if (/^[a-f]\s*-\s*(equity|section|hybrid|fixed|international|fund)/i.test(clean)) return true;
  return false;
}

function isRateToken(str) {
  const s = normalizeText(str);
  return /^[+-]?\d+(?:\.\d+)?\s*%?$/.test(s);
}

async function extractPagesItems(filepath) {
  const data = new Uint8Array(fs.readFileSync(filepath));
  const doc = await pdfjsLib.getDocument({ data, verbosity: 0 }).promise;
  const pages = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const content = await page.getTextContent();
    const items = [];

    for (const it of content.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, it.transform);
      const x = tx[4];
      const y = tx[5];
      const w = Math.max(it.width || 4, 2);
      const h = Math.max(Math.abs(tx[3]) || Math.abs(it.height) || 8, 6);
      items.push({
        str: normalizeText(it.str),
        x,
        y,
        w,
        h,
        xEnd: x + w,
        xMid: x + w / 2,
      });
    }

    pages.push({ pageNumber: p, width: viewport.width, height: viewport.height, items });
  }

  return pages;
}

function groupIntoLines(items, yTolerance = 3.2) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    let target = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (Math.abs(lines[i].y - item.y) <= yTolerance) {
        target = lines[i];
        break;
      }
      if (item.y - lines[i].y > yTolerance * 2) break;
    }
    if (!target) {
      target = { y: item.y, items: [] };
      lines.push(target);
    }
    target.items.push(item);
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items.map((i) => i.str).join(' ');
  }
  return lines;
}

function extractTenureLabel(headerText) {
  const h = normalizeText(headerText);
  if (/day\s*1\s*onwards/i.test(h)) return 'Day 1 Onwards';
  if (/upto\s*3\s*years?|first\s*3\s*years?|year\s*1\s*to\s*(?:year\s*)?3|1\s*-\s*3\s*yrs?|1st\s*-?\s*3rd\s*year|year\s*1,2,3/i.test(h)) {
    return '1st to 3rd Year';
  }
  if (/1st\s*(?:year|yr)|year\s*1\b|first\s*year/i.test(h)) return '1st Year';
  if (/2nd\s*(?:to|and)\s*3rd\s*year|2nd\s*yr\.?\s*to\s*3rd\s*yr/i.test(h)) return '2nd to 3rd Year';
  if (/2nd\s*to\s*4th\s*year/i.test(h)) return '2nd to 4th Year';
  if (/2nd\s*(?:year|yr)\s*onwards|year\s*2\s*onwards/i.test(h)) return '2nd Year Onwards';
  if (/2nd\s*(?:year|yr)/i.test(h)) return '2nd Year';
  if (/3rd\s*(?:year|yr)\s*onwards/i.test(h)) return '3rd Year Onwards';
  if (/3rd\s*(?:year|yr)/i.test(h)) return '3rd Year';
  if (/4th\s*(?:year|yr)s?\s*onwards|year\s*4\s*(?:&|and)?\s*onwards/i.test(h)) return '4th Year Onwards';
  if (/4th\s*(?:year|yr)/i.test(h)) return '4th Year';
  if (/5th\s*(?:year|yr)\s*onwards/i.test(h)) return '5th Year Onwards';
  const period = parsePeriod(h);
  if (period && /\b(?:till|until|up\s*to|onwards?)\b/i.test(h)) return period.label;
  return 'Trail (p.a.)';
}

function isLikelyDataRow(line, isBps = false) {
  const rateTokens = line.items.filter((it) => isRateToken(it.str));
  if (rateTokens.length === 0) return false;
  const textLower = line.text.toLowerCase();
  if (/\b(gst\s*@|including\s*gst|excluding\s*gst|commission|trail\s*1st|year\s*1,2,3|2nd\s*year\s*onwards|from\s*date|to\s*date|closing\s*aum|exit\s*load\s*structure|corporate\s*office:|gst\s*number:|page\s*\d+\s*of\s*\d+|generation\s*date|downloaded\s*on)\b/i.test(textLower)) {
    return false;
  }
  const nonYearRates = rateTokens.filter((it) => {
    const v = parseFloat(it.str);
    if (!Number.isFinite(v) || v >= 1000 || /^20\d{2}$/.test(it.str)) return false;
    // Prevent scheme names with index numbers like "Nifty Midcap 150 Momentum 50" from matching as rate rows
    if (!isBps && !it.str.includes('.') && !it.str.includes('%') && it.x < 260) return false;
    return true;
  });
  return nonYearRates.length >= 1;
}

function build2DGroupBoxes(groupItems) {
  const sorted = [...groupItems].sort((a, b) => a.xMid - b.xMid || a.y - b.y);
  const boxes = [];
  for (const it of sorted) {
    // Only merge into existing box if horizontally overlapping or very tight gap (<= 2pt)
    const box = boxes.find((b) => !(it.x > b.xMax + 2 || it.xEnd < b.xMin - 2));
    if (box) {
      box.items.push(it);
      box.xMin = Math.min(box.xMin, it.x);
      box.xMax = Math.max(box.xMax, it.xEnd);
      box.xMid = (box.xMin + box.xMax) / 2;
    } else {
      boxes.push({ xMin: it.x, xMax: it.xEnd, xMid: it.xMid, items: [it] });
    }
  }
  for (const b of boxes) {
    b.items.sort((a, c) => a.y - c.y || a.x - c.x);
    b.text = normalizeText(b.items.map((i) => i.str).join(' '));
  }
  boxes.sort((a, b) => a.xMid - b.xMid);
  return boxes;
}

function buildTableSchema(headerLines, sampleDataLines, docContext) {
  if (!headerLines.length) return null;

  const allHeaderItems = headerLines.flatMap((l, rowIdx) =>
    l.items
      .filter((it) => !TITLE_ITEM_RE.test(it.str))
      .map((it) => ({ ...it, rowIdx, y: l.y }))
  );

  // 1. Find the Scheme column header item (ignore "SEBI Scheme categorization")
  let schemeHeaderItem =
    allHeaderItems.find((it) => /\b(scheme\s*name|name\s*of\s*(?:the\s*)?(?:scheme|fund)|type\s*of\s*brokerage|fund\s*type,?\s*fund\s*name)\b/i.test(it.str)) ||
    allHeaderItems.find((it) => SCHEME_HEADER_RE.test(it.str) && !/sebi\s*scheme|scheme\s*categor|scheme\s*abc/i.test(it.str));
  if (!schemeHeaderItem) return null;

  // Require at least one rate/commission header keyword in the header band
  const hasAnyRateHeader = allHeaderItems.some((it) =>
    /\b(trail|trailer|gst|base|commission|brokerage|total|payout|1st|2nd|3rd|4th|5th|upto|without\s*gst|excluding|including)\b/i.test(it.str.replace(/_/g, ' '))
  );
  if (!hasAnyRateHeader) return null;

  // 2. Non-rate column headers
  const otherNonRateHeaders = allHeaderItems.filter(
    (it) =>
      it !== schemeHeaderItem &&
      NON_RATE_COL_RE.test(it.str) &&
      !/^(excluding|including|without)\s*gst/i.test(it.str) &&
      !/\b(trail|payout|total|base|1st|2nd|3rd|4th|5th)\b/i.test(it.str)
  );

  const rateHeaderItems = allHeaderItems.filter(
    (it) =>
      it !== schemeHeaderItem &&
      !NON_RATE_COL_RE.test(it.str) &&
      /\b(trail|trailer|base|total|1st|2nd|3rd|4th|5th|upto|without\s*gst|gst|payout|commission|open|day\s*1)\b/i.test(it.str.replace(/_/g, ' '))
  );
  const firstRateHeaderX = rateHeaderItems.length > 0 ? Math.min(...rateHeaderItems.map((it) => it.x)) : schemeHeaderItem.xEnd + 15;

  const closingAumHeader = otherNonRateHeaders.find((h) => /closing\s*aum|from\s*date|to\s*date/i.test(h.str));
  let minRateRegionX = schemeHeaderItem.xEnd + 5;
  if (closingAumHeader && closingAumHeader.x < firstRateHeaderX) {
    minRateRegionX = Math.max(minRateRegionX, closingAumHeader.xEnd + 5);
  }
  for (const h of otherNonRateHeaders) {
    if (h.x > schemeHeaderItem.x && h.xEnd < firstRateHeaderX + 15) {
      minRateRegionX = Math.max(minRateRegionX, h.xEnd - 5);
    }
  }
  minRateRegionX = Math.min(minRateRegionX, firstRateHeaderX - 15);

  // 3. Detect X-centers of actual numeric rate columns from sampleDataLines
  const xClusters = [];
  for (const dLine of sampleDataLines) {
    for (const it of dLine.items) {
      if (!isRateToken(it.str)) continue;
      if (it.xMid < minRateRegionX) continue;
      if (closingAumHeader && Math.abs(it.xMid - closingAumHeader.xMid) < 35 && !it.str.includes('.')) continue;

      const cluster = xClusters.find((c) => Math.abs(c.xMid - it.xMid) < 14);
      if (cluster) {
        cluster.samples.push(it);
        cluster.xMin = Math.min(cluster.xMin, it.x);
        cluster.xMax = Math.max(cluster.xMax, it.xEnd);
        cluster.xMid = cluster.samples.reduce((s, p) => s + p.xMid, 0) / cluster.samples.length;
      } else {
        xClusters.push({ xMin: it.x, xMax: it.xEnd, xMid: it.xMid, samples: [it] });
      }
    }
  }

  const minHits = sampleDataLines.length >= 4 ? 2 : 1;
  const rateClusters = xClusters
    .filter((c) => c.samples.length >= minHits)
    .sort((a, b) => a.xMid - b.xMid);

  if (rateClusters.length === 0) return null;

  // 4. Scheme column X bounds
  const leftNonRate = otherNonRateHeaders
    .filter((h) => h.xEnd < schemeHeaderItem.xMid - 10)
    .sort((a, b) => b.xEnd - a.xEnd)[0];

  const rightNonRate = otherNonRateHeaders
    .filter((h) => h.x > schemeHeaderItem.xMid + 10 && h.x < rateClusters[0].xMin)
    .sort((a, b) => a.x - b.x)[0];

  let schemeXMin = leftNonRate ? leftNonRate.xEnd + 2 : 0;
  let schemeXMax = rightNonRate ? rightNonRate.x - 4 : rateClusters[0].xMin - 8;

  if (sampleDataLines.length > 0) {
    if (leftNonRate) {
      const dataStarts = [];
      for (const dLine of sampleDataLines) {
        const itemsBeforeRate = dLine.items.filter((it) => it.xEnd < rateClusters[0].xMin - 4 && !isRateToken(it.str));
        if (itemsBeforeRate.length >= 2) {
          dataStarts.push(itemsBeforeRate[1].x);
        }
      }
      if (dataStarts.length > 0) {
        const minSecondX = Math.min(...dataStarts);
        if (minSecondX < schemeXMin && minSecondX > leftNonRate.x) {
          schemeXMin = minSecondX - 4;
        }
      }
    }
    if (rightNonRate) {
      let minRightColStart = Infinity;
      for (const dLine of sampleDataLines) {
        const midItems = dLine.items.filter(
          (it) => it.xMid >= schemeXMin && it.xEnd < rateClusters[0].xMin - 4 && !isRateToken(it.str)
        );
        if (midItems.length >= 2) {
          for (let m = 1; m < midItems.length; m++) {
            const gap = midItems[m].x - midItems[m - 1].xEnd;
            if (gap > 14 || midItems[m].x >= rightNonRate.x - 30) {
              minRightColStart = Math.min(minRightColStart, midItems[m].x);
              break;
            }
          }
        }
      }
      if (minRightColStart < Infinity && minRightColStart > schemeHeaderItem.xEnd) {
        schemeXMax = Math.min(schemeXMax, minRightColStart - 3);
      }
    }
  }
  schemeXMax = Math.max(schemeXMax, schemeHeaderItem.xEnd + 10);

  // 5. Assign header items onto rate columns
  const colBounds = rateClusters.map((c, idx) => ({
    min: idx === 0 ? Math.max(schemeXMax + 2, c.xMin - 45) : (rateClusters[idx - 1].xMid + c.xMid) / 2,
    max: idx === rateClusters.length - 1 ? c.xMax + 65 : (c.xMid + rateClusters[idx + 1].xMid) / 2,
  }));

  const colHeaders = rateClusters.map((c) => ({
    ...c,
    topGroupTexts: [],
    leafTexts: [],
  }));

  const schemeRowIdx = schemeHeaderItem.rowIdx;
  const upperGroupItems = [];
  const leafCandidateRows = [];

  for (let r = 0; r < headerLines.length; r++) {
    const rowRateItems = allHeaderItems
      .filter((it) => it.rowIdx === r && it.xMid >= colBounds[0].min - 25 && !SCHEME_HEADER_RE.test(it.str) && !NON_RATE_COL_RE.test(it.str))
      .sort((a, b) => a.x - b.x);
    if (rowRateItems.length === 0) continue;

    // A row is a group header row ONLY if it contains wide multi-column group labels
    // (like "Base Commission", "Commission including GST", "Trail Excluding GST", "Upto 3 Years", etc.)
    // and NOT per-column leaf labels like "1st Yr.", "2nd Yr. to", "4th Yr."!
    const hasPerColLeafLabels = rowRateItems.some((it) =>
      /^(?:1st|2nd|3rd|4th|5th)\s*(?:yr|year)\.?(\s*to)?$/i.test(it.str.replace(/_/g, ' ')) ||
      /^(without|gst|amt|total)$/i.test(it.str)
    );
    const isBroadGroupRow =
      !hasPerColLeafLabels &&
      (r < schemeRowIdx ||
        (rowRateItems.length <= Math.ceil(rateClusters.length / 2) &&
          rowRateItems.some((it) =>
            /\b(commission|trail\s*brokerage|trail\s*excluding|trail\s*including|trail\s*fees|base\s*commission|upto\s*3\s*years|first\s*3\s*years|4th\s*years?|year\s*1,2,3|base\s*plus)\b/i.test(it.str) || parsePeriod(it.str)
          )));

    if (isBroadGroupRow && r <= schemeRowIdx) {
      upperGroupItems.push(...rowRateItems);
    } else {
      leafCandidateRows.push({ r, items: rowRateItems });
    }
  }

  // Assign 2D Group Boxes from upperGroupItems
  if (upperGroupItems.length > 0) {
    const filteredUpper = upperGroupItems.filter(
      (it) => !/^(trail\s*brokerage|trail\s*fees\s*\(per\s*annum\))$/i.test(it.str)
    );
    const allBoxCandidates = build2DGroupBoxes(filteredUpper);
    const totalRateSpan = rateClusters[rateClusters.length - 1].xMax - rateClusters[0].xMin;
    const meaningfulBoxes = allBoxCandidates.filter(
      (b) => b.xMax - b.xMin < totalRateSpan * 0.85 || allBoxCandidates.length === 1
    );

    if (meaningfulBoxes.length > 0) {
      for (let ci = 0; ci < colHeaders.length; ci++) {
        const col = colHeaders[ci];
        let matchedBox = null;
        if (meaningfulBoxes.length === 1) {
          const b = meaningfulBoxes[0];
          if (col.xMid >= b.xMin - 45 && col.xMid <= b.xMax + 45) {
            matchedBox = b;
          }
        } else {
          for (let bi = 0; bi < meaningfulBoxes.length; bi++) {
            const b = meaningfulBoxes[bi];
            const leftB = bi === 0 ? -Infinity : (meaningfulBoxes[bi - 1].xMid + b.xMid) / 2;
            const rightB = bi === meaningfulBoxes.length - 1 ? Infinity : (b.xMid + meaningfulBoxes[bi + 1].xMid) / 2;
            if (col.xMid >= leftB && col.xMid <= rightB) {
              if (col.xMid >= b.xMin - 28 && col.xMid <= b.xMax + 28) {
                matchedBox = b;
              }
              break;
            }
          }
        }
        if (matchedBox) {
          col.topGroupTexts.push(matchedBox.text);
        }
      }
    }
  }

  // Assign leafCandidateRows items to exact rate columns (and handle sub-group rows like DSP "Year 1,2,3 | Year 4 & Onwards")
  for (const { items } of leafCandidateRows) {
    const isSubGroupRow =
      items.length <= Math.ceil(rateClusters.length / 2) &&
      items.some((it) => /\b(year\s*1,2,3|year\s*4\s*&\s*onwards|upto\s*3\s*years|4th\s*year\s*onwards)\b/i.test(it.str)) &&
      !items.some((it) => /\btotal\b/i.test(it.str));

    if (isSubGroupRow && items.length >= 2) {
      for (let ci = 0; ci < colHeaders.length; ci++) {
        const col = colHeaders[ci];
        for (let gi = 0; gi < items.length; gi++) {
          const g = items[gi];
          const leftB = gi === 0 ? -Infinity : (items[gi - 1].xMid + g.xMid) / 2;
          const rightB = gi === items.length - 1 ? Infinity : (g.xMid + items[gi + 1].xMid) / 2;
          if (col.xMid >= leftB && col.xMid <= rightB) {
            col.topGroupTexts.push(g.str);
            break;
          }
        }
      }
      continue;
    }

    for (const it of items) {
      // Handle packed multi-year leaf items like Kotak "1st Year 2nd Year" or "4th Year 5th Year Onwards"
      const multiMatch = it.str.match(/^((?:1st|2nd|3rd|4th|5th)\s*Year)\s+((?:1st|2nd|3rd|4th|5th)\s*Year(?:\s*Onwards)?)$/i);
      if (multiMatch) {
        const covered = [];
        for (let ci = 0; ci < colBounds.length; ci++) {
          if (colHeaders[ci].xMid >= it.x - 10 && colHeaders[ci].xMid <= it.xEnd + 10) {
            covered.push(ci);
          }
        }
        if (covered.length === 2) {
          colHeaders[covered[0]].leafTexts.push(multiMatch[1]);
          colHeaders[covered[1]].leafTexts.push(multiMatch[2]);
          continue;
        }
      }

      let targetIdx = colBounds.findIndex((b) => it.xMid >= b.min && it.xMid <= b.max);
      if (targetIdx === -1) {
        let bestDist = Infinity;
        for (let ci = 0; ci < colHeaders.length; ci++) {
          const d = Math.abs(colHeaders[ci].xMid - it.xMid);
          if (d < bestDist) {
            bestDist = d;
            targetIdx = ci;
          }
        }
      }
      if (targetIdx >= 0) {
        colHeaders[targetIdx].leafTexts.push(it.str);
      }
    }
  }

  const tableHasGstComponentCol = colHeaders.some((c) => {
    const leaf = normalizeText(c.leafTexts.join(' '));
    const full = normalizeText([...c.topGroupTexts, ...c.leafTexts].join(' '));
    return isGstComponentHeader(leaf) || isGstComponentHeader(full);
  });

  const classifiedCols = colHeaders.map((c, idx) => {
    const groupHeader = normalizeText(c.topGroupTexts.join(' '));
    const leafHeader = normalizeText(c.leafTexts.join(' '));
    const fullHeader = normalizeText([groupHeader, leafHeader].filter(Boolean).join(' | '));
    const gstClass = classifyRateColumnHeader(fullHeader, {
      ...docContext,
      tableHasGstComponentCol,
    });
    const headerPeriod = parsePeriod(groupHeader) || parsePeriod(leafHeader);
    const headerYear =
      extractYearFromHeaderLabel(groupHeader) ||
      extractYearFromHeaderLabel(leafHeader) ||
      (headerPeriod && { yearLabel: headerPeriod.year, yearType: 'CALENDAR' });
    const tenure = extractTenureLabel(`${groupHeader} ${leafHeader}`);

    return {
      idx,
      xMid: c.xMid,
      xBoundMin: colBounds[idx].min,
      xBoundMax: colBounds[idx].max,
      fullHeader,
      leafHeader,
      groupHeader,
      gstClass,
      tenure,
      headerYear,
      headerPeriod,
    };
  });

  return {
    schemeCol: { xMin: schemeXMin, xMax: schemeXMax, item: schemeHeaderItem },
    rateCols: classifiedCols,
    tableHasGstComponentCol,
  };
}

function parsePageTables(page, state) {
  const lines = groupIntoLines(page.items, 3.4);
  const extracted = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (state.stopped && /18\)\s*illustration/i.test(line.text)) {
      state.stopped = false;
      i++;
      continue;
    }
    if (SECTION_STOP_RE.test(line.text) && !/illustration/i.test(line.text)) {
      state.stopped = true;
      break;
    }
    if (state.stopped) {
      i++;
      continue;
    }

    // Only match a table header row if a NON-category item contains a scheme header keyword
    const hasSchemeHeaderItem =
      !isCategoryHeaderText(line.text) &&
      !isLikelyDataRow(line, state.docContext.isBps) &&
      line.items.some((it) => SCHEME_HEADER_RE.test(it.str) && !/sebi\s*scheme|scheme\s*categor|scheme\s*abc|exit\s*load\s*for/i.test(it.str));

    if (hasSchemeHeaderItem) {
      let topIdx = i;
      while (topIdx > 0) {
        const prev = lines[topIdx - 1];
        if (line.y - prev.y > 58) break;
        if (isLikelyDataRow(prev, state.docContext.isBps)) break;
        const nonTitleItems = prev.items.filter((it) => !TITLE_ITEM_RE.test(it.str));
        if (nonTitleItems.length === 0) break;
        if (/^(the\s*information\s*contained|mfd\s*-|st$|rd$|th$|communication|document\s*effective|gst\s*number|document\s*page)/i.test(prev.text)) break;
        if (/\b(trail|trailer|gst|base|commission|brokerage|year|yr|upto|total|payout|excluding|including|without|open|december|january|1st|2nd|3rd|4th|5th|illustration|exit\s*load|benchmark|date|scheme|category)\b/i.test(prev.text.replace(/_/g, ' ')) || prev.items.filter((it) => parsePeriod(it.str)).length >= 2) {
          topIdx--;
        } else {
          break;
        }
      }

      let bottomIdx = i;
      while (bottomIdx + 1 < lines.length && bottomIdx - topIdx < 8) {
        const nxt = lines[bottomIdx + 1];
        if (isLikelyDataRow(nxt, state.docContext.isBps) || isCategoryHeaderText(nxt.text)) break;
        if (nxt.y - lines[bottomIdx].y > 28) break;
        bottomIdx++;
      }

      const headerBand = lines.slice(topIdx, bottomIdx + 1);
      const sampleDataLines = [];
      for (let s = bottomIdx + 1; s < lines.length && sampleDataLines.length < 12; s++) {
        if (SECTION_STOP_RE.test(lines[s].text)) break;
        if (isLikelyDataRow(lines[s], state.docContext.isBps)) sampleDataLines.push(lines[s]);
      }

      const schema = buildTableSchema(headerBand, sampleDataLines, state.docContext);
      if (schema) {
        state.activeSchema = schema;
        state.currentCategory = null;
        i = bottomIdx + 1;
        continue;
      }
    }

    if (state.activeSchema) {
      const schema = state.activeSchema;

      if (/^(page\s*\d+\s*of\s*\d+|private\s*&?\s*confidential|confidential|generated\s*on|generation\s*date|arn[\s:-]*\d+|stay\s*ahead|netra\s*for|perc-\s*percentage|the\s*rates,\s*i\.e\.|applicable\s*arn|subject\s*to\s*changes|\*\s*conditions\s*apply|\*\*\s*investment\s*accepted|we\s*look\s*forward|regards,|note\s*[–:-]|quant\s*mutual\s*fund|corporate\s*office:|tel:|schemes\s*are\s*available|in\s*case\s*of\s*any\s*regulatory|\$\s*the\s*brokerage)/i.test(line.text)) {
        i++;
        continue;
      }

      if (/exit\s*load\s*for\s*whiteoak|investor\s*exit\s*upon\s*subscription|if\s*redeemed\s*before\s*\d+\s*day/i.test(line.text)) {
        i++;
        continue;
      }

      if (isCategoryHeaderText(line.text) && line.items.filter((it) => isRateToken(it.str)).length === 0) {
        state.currentCategory = normalizeText(line.text);
        i++;
        continue;
      }

      const rateItems = line.items.filter(
        (it) => isRateToken(it.str) && it.xMid >= schema.rateCols[0].xBoundMin && it.xMid <= schema.rateCols[schema.rateCols.length - 1].xBoundMax
      );

      const schemeItems = line.items.filter(
        (it) => it.xMid >= schema.schemeCol.xMin && it.xMid <= schema.schemeCol.xMax && !isRateToken(it.str)
      );
      const schemeText = normalizeText(schemeItems.map((it) => it.str).join(' '));

      const leftCatItems = line.items.filter(
        (it) => it.xMax < schema.schemeCol.xMin + 2 && !isRateToken(it.str)
      );
      if (leftCatItems.length > 0) {
        const catCandidate = normalizeText(leftCatItems.map((it) => it.str).join(' '));
        if (catCandidate.length >= 3 && catCandidate.length <= 45 && !/^(all|fixed|no|yes|nil|\d+\s*days?)$/i.test(catCandidate)) {
          state.currentCategory = catCandidate;
        }
      }

      if (rateItems.length > 0 && isLikelyDataRow(line, state.docContext.isBps)) {
        const colValues = new Map();
        for (const rItem of rateItems) {
          for (const col of schema.rateCols) {
            if (rItem.xMid >= col.xBoundMin && rItem.xMid <= col.xBoundMax) {
              colValues.set(col.idx, rItem.str);
              break;
            }
          }
        }

        let fullSchemeText = schemeText;
        const rowPeriod = parseRowPeriod(line.text);
        if (state.pendingSchemeParts.length > 0) {
          const lastPending = state.pendingSchemeParts[state.pendingSchemeParts.length - 1];
          if (Math.abs(line.y - lastPending.y) <= 22) {
            const combinedParts = state.pendingSchemeParts.map((p) => p.text);
            if (fullSchemeText) combinedParts.push(fullSchemeText);
            fullSchemeText = normalizeText(combinedParts.join(' '));
          }
          state.pendingSchemeParts = [];
        }

        // Look ahead for wrapped scheme text lines OR disjoint rate cells vertically centered slightly off (e.g. Bandhan 3-line cells)
        while (i + 1 < lines.length) {
          const nextLine = lines[i + 1];
          if (Math.abs(nextLine.y - line.y) > 15) break;

          const nextRateItems = nextLine.items.filter(
            (it) => isRateToken(it.str) && it.xMid >= schema.rateCols[0].xBoundMin && it.xMid <= schema.rateCols[schema.rateCols.length - 1].xBoundMax
          );
          const nextSchemeItems = nextLine.items.filter(
            (it) => it.xMid >= schema.schemeCol.xMin && it.xMid <= schema.schemeCol.xMax && !isRateToken(it.str)
          );
          const nextText = normalizeText(nextSchemeItems.map((it) => it.str).join(' '));

          if (nextRateItems.length > 0) {
            // Check if nextRateItems are strictly DISJOINT from already-populated columns AND within 8pt (like Bandhan multi-line cell)
            const nextColIndices = [];
            for (const rItem of nextRateItems) {
              const col = schema.rateCols.find((c) => rItem.xMid >= c.xBoundMin && rItem.xMid <= c.xBoundMax);
              if (col) nextColIndices.push({ idx: col.idx, str: rItem.str });
            }
            const isDisjointSplit =
              Math.abs(nextLine.y - line.y) <= 13 &&
              nextColIndices.length > 0 &&
              nextColIndices.every((nc) => !colValues.has(nc.idx)) &&
              colValues.size < schema.rateCols.length;

            if (isDisjointSplit) {
              for (const nc of nextColIndices) colValues.set(nc.idx, nc.str);
              if (nextText && !isCategoryHeaderText(nextText)) {
                fullSchemeText = normalizeText(`${fullSchemeText} ${nextText}`);
              }
              i++;
              continue;
            }
            break;
          }

          if (!nextText || isCategoryHeaderText(nextText) || SECTION_STOP_RE.test(nextText)) break;

          const lineAfterNext = lines[i + 2];
          const afterNextHasRates = lineAfterNext && Math.abs(lineAfterNext.y - nextLine.y) <= 15 &&
            lineAfterNext.items.some((it) => isRateToken(it.str) && it.xMid >= schema.rateCols[0].xBoundMin);
          if (afterNextHasRates && !/^(fund|plan|fof|index|scheme|series|erstwhile|formerly|\(|of\b|equity|debt|asset|conservative|aggressive|100\b)/i.test(nextText)) {
            break;
          }
          fullSchemeText = normalizeText(`${fullSchemeText} ${nextText}`);
          i++;
        }

        fullSchemeText = fullSchemeText.replace(/^\d+\)\s*/, '').trim();

        if (
          fullSchemeText &&
          fullSchemeText.length >= 5 &&
          !/^(scheme\s*abc|scheme\s*xyz|investor\s*exit|exit\s*loads?\s*as\s*a\s*%)/i.test(fullSchemeText) &&
          !/^(scheme\s*name|exit\s*load|benchmark|category|class|asset\s*class)$/i.test(fullSchemeText)
        ) {
          extracted.push({
            pageNumber: page.pageNumber,
            rowIndex: extracted.length + 1,
            schemeName: fullSchemeText,
            category: state.currentCategory,
            schema,
            colValues,
            rowPeriod,
          });
        }
      } else if (schemeText && !isCategoryHeaderText(schemeText) && !SCHEME_HEADER_RE.test(schemeText)) {
        if (state.pendingSchemeParts.length > 0 && Math.abs(line.y - state.pendingSchemeParts[state.pendingSchemeParts.length - 1].y) > 16) {
          state.pendingSchemeParts = [];
        }
        state.pendingSchemeParts.push({ y: line.y, text: schemeText });
      }
    }

    i++;
  }

  return extracted;
}

export async function parsePdfFile(filepath, filename, fallbackYear) {
  const pages = await extractPagesItems(filepath);
  const fullText = pages.map((p) => groupIntoLines(p.items).map((l) => l.text).join('\n')).join('\n');

  const isBps = /\bin\s*bps\s*per\s*annum\b/i.test(fullText);
  const docExplicitlyExclGst =
    /rates\s*(?:specified|mentioned|communicated)?\s*(?:in\s*this\s*structure\s*)?(?:above\s*)?(?:are|is)\s*exclusive\s*of\s*(?:gst|all\s*taxes|statutory\s*levies)/i.test(fullText) ||
    /commission\s*(?:rates|structure)\s*(?:are|is)\s*exclusive\s*of\s*(?:all\s*taxes|gst)/i.test(fullText) ||
    /\(\s*excluding\s*gst\s*\)/i.test(fullText);

  const docHasInclSection = /including\s*gst|incl\.?\s*gst|total\s*payout|total\s*trail|18\)\s*illustration/i.test(fullText);

  const periodInfo = extractPeriodAndYear(fullText, filename, fallbackYear);

  const state = {
    activeSchema: null,
    currentCategory: null,
    pendingSchemeParts: [],
    stopped: false,
    docContext: {
      docExplicitlyExclGst,
      docHasInclSection,
      isBps,
    },
  };

  let rawRows = [];
  for (const page of pages) {
    state.pendingSchemeParts = [];
    const pageRows = parsePageTables(page, state);
    rawRows.push(...pageRows);
  }

  const schemesWithIncl = new Set();
  for (const row of rawRows) {
    const hasIncl = row.schema.rateCols.some((c) => c.gstClass === GST_CLASS.INCL_GST && row.colValues.has(c.idx));
    if (hasIncl) schemesWithIncl.add(normalizeSchemeName(row.schemeName));
  }

  // If document has a dedicated GST-inclusive Illustration section (e.g. Quant Page 3) and earlier pages only had Without-GST tables,
  // prefer the GST-inclusive rows and drop stale earlier-page rows for the same document when Page 3 covers the schemes.
  const hasIllustrationInclTable = /18\)\s*illustration/i.test(fullText) && schemesWithIncl.size >= 10;

  const records = [];
  for (const row of rawRows) {
    const norm = normalizeSchemeName(row.schemeName);
    const inclCols = row.schema.rateCols.filter((c) => c.gstClass === GST_CLASS.INCL_GST);

    if (inclCols.length === 0 && (schemesWithIncl.has(norm) || hasIllustrationInclTable)) {
      continue;
    }

    const rowInfo = { ...periodInfo, effectivePeriod: rowPeriodLabel(row.rowPeriod, periodInfo.effectivePeriod) };
    const usable = row.schema.rateCols.filter((c) => c.gstClass !== GST_CLASS.GST_COMPONENT_ONLY && c.gstClass !== GST_CLASS.CUMULATIVE_PAYOUT);

    for (const { yearLabel, yearType, effectivePeriod, cols } of groupColumnsByPeriod(usable.length ? usable : row.schema.rateCols, rowInfo)) {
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
      let needsVerification = 0;
      let verificationReason = null;
      let notesParts = [];

      const hasSlabs = [...gIncl, ...gExcl].some((c) => /base\s*plus|\bopen\b/i.test(c.fullHeader));

      if (hasSlabs) {
        const inclSlabs = {};
        const exclSlabs = {};
        for (const col of gIncl) {
          const parsed = parseExactPercentage(row.colValues.get(col.idx), isBps);
          const slabName = /base\s*plus/i.test(col.fullHeader)
            ? 'Base Plus (>2 Cr)'
            : /\bopen\b/i.test(col.fullHeader)
              ? 'Open (<50L)'
              : 'Base (50L-2Cr)';
          if (parsed) inclSlabs[slabName] = parsed;
        }
        for (const col of gExcl) {
          const parsed = parseExactPercentage(row.colValues.get(col.idx), isBps);
          const slabName = /base\s*plus/i.test(col.fullHeader)
            ? 'Base Plus (>2 Cr)'
            : /\bopen\b/i.test(col.fullHeader)
              ? 'Open (<50L)'
              : 'Base (50L-2Cr)';
          if (parsed) exclSlabs[slabName] = parsed;
        }

        const primaryInclParsed = inclSlabs['Base (50L-2Cr)'] || Object.values(inclSlabs)[0] || null;
        const primaryExclParsed = exclSlabs['Base (50L-2Cr)'] || Object.values(exclSlabs)[0] || null;

        if (primaryInclParsed) {
          primaryInclNumeric = primaryInclParsed.numeric;
          primaryInclDisplay = primaryInclParsed.display;
        }
        if (primaryExclParsed) {
          primaryExclNumeric = primaryExclParsed.numeric;
          primaryExclDisplay = primaryExclParsed.display;
        }

        for (const [k, v] of Object.entries(inclSlabs)) tenureInclRates[k] = v.display;
        for (const [k, v] of Object.entries(exclSlabs)) tenureExclRates[k] = v.display;

        const slabNotes = [];
        for (const slab of ['Base Plus (>2 Cr)', 'Base (50L-2Cr)', 'Open (<50L)']) {
          if (inclSlabs[slab] || exclSlabs[slab]) {
            slabNotes.push(`${slab}: Incl ${inclSlabs[slab]?.display || '—'} / Excl ${exclSlabs[slab]?.display || '—'}`);
          }
        }
        if (slabNotes.length) notesParts.push(slabNotes.join(' | '));
      } else {
        for (const col of gIncl) {
          const parsed = parseExactPercentage(row.colValues.get(col.idx), isBps);
          if (parsed) {
            tenureInclRates[col.tenure] = parsed.display;
            if (primaryInclNumeric === null) {
              primaryInclNumeric = parsed.numeric;
              primaryInclDisplay = parsed.display;
            }
          }
        }
        for (const col of gExcl) {
          const parsed = parseExactPercentage(row.colValues.get(col.idx), isBps);
          if (parsed) {
            tenureExclRates[col.tenure] = parsed.display;
            if (primaryExclNumeric === null) {
              primaryExclNumeric = parsed.numeric;
              primaryExclDisplay = parsed.display;
            }
          }
        }
        if (gIncl.length === 0 && gExcl.length === 0 && gAssumedIncl.length > 0) {
          for (const col of gAssumedIncl) {
            const parsed = parseExactPercentage(row.colValues.get(col.idx), isBps);
            if (parsed) {
              tenureInclRates[col.tenure] = parsed.display;
              if (primaryInclNumeric === null) {
                primaryInclNumeric = parsed.numeric;
                primaryInclDisplay = parsed.display;
              }
            }
          }
          if (primaryInclNumeric !== null) {
            inclGstAssumed = 1;
          }
        }
      }

      if (primaryInclNumeric !== null && primaryExclNumeric !== null) {
        gstStatus = 'BOTH';
        gstReason = 'Both GST-inclusive and GST-exclusive percentages explicitly provided in source.';
      } else if (primaryInclNumeric !== null && inclGstAssumed === 1) {
        gstStatus = 'ASSUMED_INCL';
        gstReason = 'GST status not mentioned in source; assumed GST-inclusive (INCL. GST ASSUMED).';
      } else if (primaryInclNumeric !== null) {
        gstStatus = 'INCL_ONLY';
        gstReason = 'Only GST-inclusive percentage explicitly provided in source.';
      } else if (primaryExclNumeric !== null) {
        gstStatus = 'EXCL_ONLY';
        gstReason = 'Only GST-exclusive percentage explicitly provided in source.';
      } else {
        gstStatus = 'NEEDS_VERIFICATION';
        needsVerification = 1;
        verificationReason = 'No valid numeric brokerage rate extracted from row.';
        gstReason = 'No valid numeric brokerage rate found; flagged for verification.';
      }

      if (isBps) {
        notesParts.push('Source values reported in bps p.a.');
      }

      records.push({
        schemeName: row.schemeName,
        normalizedScheme: norm,
        category: row.category || null,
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
        needsVerification,
        verificationReason,
        sourceFilename: filename,
        sourceLocation: `Page ${row.pageNumber}, Row ${row.rowIndex}`,
        notes: notesParts.length ? notesParts.join(' | ') : null,
      });
    }
  }

  return {
    fullText,
    periodInfo,
    records,
  };
}
