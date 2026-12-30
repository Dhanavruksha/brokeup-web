import { openDatabase } from '../db/schema.js';
import { runInitialSourceExtraction, getDirectorySummary } from '../db/repository.js';

const db = openDatabase();
const report = await runInitialSourceExtraction(db);
const summary = getDirectorySummary(db);

console.log('=== INITIAL EXTRACTION REPORT ===');
console.log('Files found:', report.filesFound);
console.log('Files processed:', report.filesProcessed);
console.log('Unsupported/failed files:', JSON.stringify(report.unsupportedOrFailedFiles, null, 2));
console.log('AMCs identified:', report.amcsIdentified.length);
console.log('Directory counters:', JSON.stringify(summary.counters, null, 2));

const years = db.prepare(`SELECT DISTINCT year_label, year_type FROM brokerage_records WHERE is_archived = 0 ORDER BY year_label`).all();
console.log('Years covered:', years);

db.close();
