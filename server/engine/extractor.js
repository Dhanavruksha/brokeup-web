import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parsePdfFile } from './pdfParser.js';
import { parseSpreadsheetFile } from './spreadsheetParser.js';
import { matchAmcFromFilenameAndText } from '../db/amcDirectory.js';

// Only used by `npm run extract` on a developer's computer
export const DEFAULT_SOURCE_DIR = process.env.SOURCE_DIR || '';
const SUPPORTED_EXTS = new Set(['.pdf', '.xlsx', '.xls', '.csv']);

export function walkFiles(dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

export function computeFileHash(filepath) {
  const buf = fs.readFileSync(filepath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Extract a single file (PDF / XLSX / XLS / CSV) without mutating the database yet.
 * Flags duplicates within the file and returns structured metadata.
 */
export async function extractSingleFile(db, filepath, originalFilename = null, fallbackYear = undefined) {
  const filename = originalFilename || path.basename(filepath);
  const ext = path.extname(filename).toLowerCase();
  const stat = fs.statSync(filepath);
  const fileHash = computeFileHash(filepath);

  if (!SUPPORTED_EXTS.has(ext)) {
    return {
      status: 'UNSUPPORTED',
      filename,
      filepath,
      fileType: ext || 'unknown',
      fileSize: stat.size,
      fileHash,
      errorMessage: `Unsupported file format (${ext || 'no extension'}). Supported: PDF, XLSX, XLS, CSV.`,
      amc: null,
      records: [],
    };
  }

  try {
    let parsed;
    if (ext === '.pdf') {
      parsed = await parsePdfFile(filepath, filename, fallbackYear);
    } else {
      parsed = parseSpreadsheetFile(filepath, filename, fallbackYear);
    }

    const amc = matchAmcFromFilenameAndText(db, filename, parsed.fullText);

    // Detect intra-file duplicate schemes (same scheme, year and period) & conflicting values
    const seen = new Map();
    const annotatedRecords = parsed.records.map((rec) => {
      const key = `${rec.normalizedScheme}::${rec.yearLabel}::${rec.effectivePeriod}`;
      let isDuplicate = 0;
      let hasConflict = 0;
      let conflictDetails = null;

      if (seen.has(key)) {
        const prev = seen.get(key);
        isDuplicate = 1;
        if (prev.rateInclGstDisplay !== rec.rateInclGstDisplay) {
          hasConflict = 1;
          conflictDetails = `Conflicting rate for '${rec.schemeName}' (${rec.yearLabel}): '${prev.rateInclGstDisplay}' (${prev.sourceLocation}) vs '${rec.rateInclGstDisplay}' (${rec.sourceLocation})`;
          prev.hasConflict = 1;
          prev.conflictDetails = conflictDetails;
        }
      } else {
        seen.set(key, rec);
      }

      return {
        ...rec,
        isDuplicate,
        hasConflict,
        conflictDetails,
      };
    });

    return {
      status: 'PROCESSED',
      filename,
      filepath,
      fileType: ext.slice(1).toUpperCase(),
      fileSize: stat.size,
      fileHash,
      errorMessage: null,
      amc,
      detectedAmcName: amc ? amc.name : filename.replace(/\.[a-z0-9]+$/i, ''),
      records: annotatedRecords,
    };
  } catch (err) {
    return {
      status: 'ERROR',
      filename,
      filepath,
      fileType: ext.slice(1).toUpperCase(),
      fileSize: stat.size,
      fileHash,
      errorMessage: err?.message || String(err),
      amc: null,
      records: [],
    };
  }
}
