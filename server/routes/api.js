import express from 'express';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {
  getDirectorySummary,
  getAmcPageData,
  getGlobalSearchIndex,
  publishFiles,
  UPDATE_MODES,
  isDateTaken,
  changeCurrentDate,
  listPastQuarters,
  getPastQuarter,
  setQuarterLive,
  getFlaggedRecords,
  resolveFlaggedRecord,
  listSyncLogs,
  recordSyncLog,
} from '../db/repository.js';
import { getMeta, setMeta } from '../db/schema.js';
import { saveToCloud } from '../db/cloudStore.js';
import { attachSession, requireAuth, requireAdmin, createAuthRouter, loadChangedIds, changeAccessIdHandler } from '../auth.js';

const MAX_FILES = 100;
const MAX_FILE_MB = 25;
const NOT_SAVED_MESSAGE =
  'The change is showing now, but it could not be saved permanently and may disappear when the app restarts. Please try again in a few minutes.';

// Each upload gets its own temporary folder, deleted as soon as the update finishes
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        req.uploadDir ||= fs.mkdtempSync(path.join(os.tmpdir(), 'brokeup-upload-'));
        cb(null, req.uploadDir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => {
      req.uploadCount = (req.uploadCount || 0) + 1;
      cb(null, `${req.uploadCount}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')}`);
    },
  }),
  defParamCharset: 'utf8',
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: MAX_FILES },
}).array('files', MAX_FILES);

function receiveFiles(req, res) {
  return new Promise((resolve, reject) => upload(req, res, (err) => (err ? reject(err) : resolve())));
}

function describeUploadError(err) {
  if (err.code === 'LIMIT_FILE_SIZE') return `One of the files is larger than ${MAX_FILE_MB} MB.`;
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return `Please upload at most ${MAX_FILES} files at a time.`;
  return err.message;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Accepts a real date such as "15 January 2027"; anything else gives null. */
function cleanDateLabel(value) {
  const m = /^(\d{1,2}) ([A-Z][a-z]+) (20\d{2})$/.exec(typeof value === 'string' ? value.trim() : '');
  if (!m) return null;
  const monthIdx = MONTHS.indexOf(m[2]);
  const day = Number(m[1]);
  if (monthIdx < 0 || day < 1 || day > new Date(Number(m[3]), monthIdx + 1, 0).getDate()) return null;
  return `${day} ${m[2]} ${m[3]}`;
}

function formatGstTag(gstStatus) {
  if (gstStatus === 'BOTH') return 'INCL. GST + EXCL. GST';
  if (gstStatus === 'INCL_ONLY') return 'INCL. GST';
  if (gstStatus === 'EXCL_ONLY') return 'EXCL. GST';
  if (gstStatus === 'ASSUMED_INCL') return 'INCL. GST (ASSUMED)';
  if (gstStatus === 'UNDEALT') return 'UNDEALT';
  return 'NEEDS VERIFICATION';
}

export function createApiRouter(db) {
  const router = express.Router();
  let updateRunning = false;
  loadChangedIds(db);

  // Never let a browser show old brokerage data from its cache
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Parse session cookie on every API call
  router.use(attachSession);

  // Public health check (no confidential info)
  router.get('/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Public auth endpoints (login / logout / check current session)
  router.use('/auth', createAuthRouter());

  // --- READ ROUTES (User OR Admin ID required) ---
  router.get('/directory', requireAuth, (req, res) => {
    const summary = getDirectorySummary(db);
    // The list of uploaded files belongs to Data Management, so only the admin receives it
    if (req.session.role !== 'admin') summary.sourceFiles = [];
    res.json(summary);
  });

  router.get('/search-index', requireAuth, (_req, res) => {
    res.json(getGlobalSearchIndex(db));
  });

  router.get('/amcs/:slug', requireAuth, (req, res) => {
    const data = getAmcPageData(db, req.params.slug);
    if (!data) return res.status(404).json({ error: 'AMC not found' });
    if (data.locked) {
      return res.status(403).json({
        error: 'This AMC is marked UNDEALT and has no brokerage files available.',
        amc: data.amc,
      });
    }
    return res.json(data);
  });

  router.get('/amcs/:slug/export', requireAuth, async (req, res) => {
    const data = getAmcPageData(db, req.params.slug);
    if (!data) return res.status(404).json({ error: 'AMC not found' });
    if (data.locked) return res.status(403).json({ error: 'AMC is UNDEALT' });
    const isAdmin = req.session.role === 'admin'; // the classification is for the admin only

    const searchQuery = String(req.query.q || '').trim().toLowerCase();
    const sortBy = req.query.sort || 'alpha-asc';
    const rateOf = (s) => s.rates.rateInclGst ?? s.rates.rateExclGst ?? null;
    const byName = (x, y) => x.schemeName.localeCompare(y.schemeName);

    const schemes = data.schemes
      .filter((s) => !searchQuery || s.schemeName.toLowerCase().includes(searchQuery) || (s.category || '').toLowerCase().includes(searchQuery))
      .sort((x, y) => {
        if (sortBy === 'alpha-desc') return byName(y, x);
        if (sortBy !== 'rate-desc' && sortBy !== 'rate-asc') return byName(x, y);
        const rx = rateOf(x);
        const ry = rateOf(y);
        if (rx === null || ry === null) return rx === ry ? byName(x, y) : rx === null ? 1 : -1;
        return sortBy === 'rate-desc' ? ry - rx : rx - ry;
      });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'BrokeUp - Brokerage Update';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet(data.amc.shortName.slice(0, 30));
    const tenureCols = data.amc.tenureColumns;
    const live = data.liveQuarters;

    sheet.addRow([`BrokeUp — Brokerage Update | ${data.amc.name}`]);
    sheet.addRow([`Updated on: ${data.amc.updatedOn} | Source-Only Policy (No GST Calculations)`]);
    sheet.addRow([]);

    const headerRow = sheet.addRow([
      'Mutual Fund Scheme',
      'Category',
      'Incl. GST',
      'Excl. GST',
      ...live.flatMap((q) => [`${q.date} – Incl. GST`, `${q.date} – Excl. GST`]),
      ...(isAdmin ? ['GST Label'] : []),
      ...tenureCols.flatMap((t) => [`${t} (Incl. GST)`, `${t} (Excl. GST)`]),
      'Effective Period',
      'Source File',
      'Source Location',
    ]);
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF141414' } };
      cell.font = { bold: true, color: { argb: 'FFD4AF37' }, size: 11 };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFD4AF37' } } };
    });

    const rateCells = (rates) => [
      `${rates.rateInclGstDisplay}${rates.inclGstAssumed ? ' (ASSUMED)' : ''}`,
      rates.rateExclGstDisplay,
    ];
    for (const s of schemes) {
      sheet.addRow([
        s.schemeName,
        s.category || '—',
        ...rateCells(s.rates),
        ...live.flatMap((q) => rateCells(s.past[q.id])),
        ...(isAdmin ? [formatGstTag(s.rates.gstStatus)] : []),
        ...tenureCols.flatMap((t) => [s.rates.tenureRates[t] || '—', s.rates.tenureExclRates[t] || '—']),
        s.rates.effectivePeriod || '—',
        s.rates.sourceFilename || '—',
        s.rates.sourceLocation || '—',
      ]);
    }

    sheet.columns.forEach((col) => {
      let maxLen = 14;
      col.eachCell({ includeEmpty: false }, (cell) => {
        const len = String(cell.value || '').length;
        if (len > maxLen) maxLen = Math.min(len + 4, 58);
      });
      col.width = maxLen;
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="BrokeUp-${data.amc.slug}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  });

  // --- ADMIN-ONLY ROUTES (Strictly blocked for User role) ---
  router.get('/admin/update-history', requireAdmin, (_req, res) => {
    res.json({ dataMonth: getMeta(db, 'data_month', ''), logs: listSyncLogs(db, 20) });
  });

  // "Update Now": read the uploaded files, publish to everyone, save permanently
  router.post('/admin/update', requireAdmin, async (req, res) => {
    if (updateRunning) {
      return res.status(409).json({ error: 'An update is already running. Please wait for it to finish.' });
    }
    updateRunning = true;
    try {
      try {
        await receiveFiles(req, res);
      } catch (err) {
        return res.status(400).json({ error: describeUploadError(err) });
      }

      const files = req.files || [];
      const dataMonth = cleanDateLabel(req.body?.dataMonth);
      if (!dataMonth) return res.status(400).json({ error: 'Please fill in the date, month and year.' });
      const mode = req.body?.mode;
      if (!UPDATE_MODES.includes(mode)) {
        return res.status(400).json({ error: 'Please choose what this upload is: a new quarter, a missed file, or a redo of the current quarter.' });
      }
      if (mode === 'new' && isDateTaken(db, dataMonth)) {
        return res.status(400).json({ error: `There is already an update dated ${dataMonth}. To fix that update, choose "Redo the current quarter". Otherwise use a different date.` });
      }
      if (mode === 'redo' && isDateTaken(db, dataMonth, { exceptCurrent: true })) {
        return res.status(400).json({ error: `An earlier quarter is already dated ${dataMonth}. Please use a different date.` });
      }
      if (files.length === 0) return res.status(400).json({ error: 'Please select the brokerage files first.' });

      const result = await publishFiles(
        db,
        files.map((f) => ({
          tempPath: f.path,
          originalFilename: f.originalname,
        })),
        { dataMonth, mode }
      );

      const published = files.length - result.errorCount;
      const status = result.inserted === 0 ? 'FAILED' : result.errorCount > 0 ? 'COMPLETED_WITH_ISSUES' : 'SUCCESS';
      setMeta(db, 'last_sync_status', status);
      const summaryMessage =
        result.inserted === 0
          ? 'Nothing was updated: no brokerage rates could be published from these files. Users still see the previous data.'
          : `${{ new: 'New quarter started', redo: 'Current quarter replaced', add: 'Added to the current quarter' }[mode]}. The new data is live for everyone (updated on ${dataMonth}): ${result.inserted} rates from ${published} of ${files.length} file(s).${result.newlyUndealt.length ? ` ${result.newlyUndealt.length} AMC(s) without a file are now UNDEALT.` : ''}`;
      recordSyncLog(db, {
        triggerType: 'ADMIN_UPLOAD',
        dataMonth,
        status,
        filesChecked: files.length,
        filesNewOrChanged: published,
        recordsInserted: result.inserted,
        recordsArchived: result.archived,
        flaggedCount: result.flaggedCount,
        errorCount: result.errorCount,
        summaryMessage,
        details: { mode, fileResults: result.fileResults, newlyUndealt: result.newlyUndealt },
      });

      let warning = null;
      try {
        await saveToCloud(db);
      } catch (err) {
        console.error('[BrokeUp] Permanent save failed:', err.message);
        warning = NOT_SAVED_MESSAGE;
      }
      return res.json({ ...result, status, dataMonth, summaryMessage, warning });
    } catch (err) {
      console.error('[BrokeUp] Update failed:', err);
      return res.status(500).json({ error: 'The update failed and nothing was changed. Please try again.' });
    } finally {
      updateRunning = false;
      if (req.uploadDir) fs.rmSync(req.uploadDir, { recursive: true, force: true });
    }
  });

  router.post('/admin/data-month', requireAdmin, async (req, res) => {
    const dataMonth = cleanDateLabel(req.body?.dataMonth);
    if (!dataMonth) return res.status(400).json({ error: 'Please fill in the date, month and year.' });
    if (isDateTaken(db, dataMonth, { exceptCurrent: true })) {
      return res.status(400).json({ error: `An earlier quarter is already dated ${dataMonth}.` });
    }
    changeCurrentDate(db, dataMonth);
    try {
      await saveToCloud(db);
      res.json({ ok: true, dataMonth });
    } catch (err) {
      console.error('[BrokeUp] Permanent save failed:', err.message);
      res.status(503).json({ error: NOT_SAVED_MESSAGE });
    }
  });

  // Control page: change the Admin ID or User ID
  router.post('/admin/access-id', requireAdmin, changeAccessIdHandler(db));

  // Historical Data: earlier quarterly updates (admin only)
  router.get('/history', requireAdmin, (_req, res) => {
    res.json({ quarters: listPastQuarters(db) });
  });

  router.get('/history/:id', requireAdmin, (req, res) => {
    const quarter = getPastQuarter(db, Number(req.params.id));
    if (!quarter) return res.status(404).json({ error: 'That update was not found.' });
    return res.json(quarter);
  });

  // "Go live": show or hide a past update next to the current rates on everyone's main page
  router.post('/history/:id/live', requireAdmin, async (req, res) => {
    if (typeof req.body?.live !== 'boolean') return res.status(400).json({ error: 'Please choose show or hide.' });
    if (!setQuarterLive(db, Number(req.params.id), req.body.live)) {
      return res.status(404).json({ error: 'That update was not found.' });
    }
    try {
      await saveToCloud(db);
      return res.json({ ok: true, quarters: listPastQuarters(db) });
    } catch (err) {
      console.error('[BrokeUp] Permanent save failed:', err.message);
      return res.status(503).json({ error: NOT_SAVED_MESSAGE });
    }
  });

  router.get('/flagged', requireAdmin, (_req, res) => {
    res.json({ records: getFlaggedRecords(db) });
  });

  router.post('/flagged/:id/resolve', requireAdmin, async (req, res) => {
    let record;
    try {
      record = resolveFlaggedRecord(db, Number(req.params.id), req.body || {});
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    try {
      await saveToCloud(db);
      return res.json({ ok: true, record });
    } catch (err) {
      console.error('[BrokeUp] Permanent save failed:', err.message);
      return res.status(503).json({ error: NOT_SAVED_MESSAGE });
    }
  });

  return router;
}
