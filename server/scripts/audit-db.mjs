import { openDatabase } from '../db/schema.js';
const db = openDatabase();
const rows = db.prepare(`
  SELECT a.name, COUNT(*) AS total,
    SUM(CASE WHEN r.gst_status = 'BOTH' THEN 1 ELSE 0 END) AS both_gst,
    SUM(CASE WHEN r.gst_status = 'INCL_ONLY' THEN 1 ELSE 0 END) AS incl_only,
    SUM(CASE WHEN r.gst_status = 'EXCL_ONLY' THEN 1 ELSE 0 END) AS excl_only,
    SUM(CASE WHEN r.gst_status = 'ASSUMED_INCL' THEN 1 ELSE 0 END) AS assumed_incl,
    MAX(r.rate_incl_gst_display) AS sample_incl,
    MAX(r.rate_excl_gst_display) AS sample_excl
  FROM brokerage_records r
  JOIN amcs a ON a.id = r.amc_id
  WHERE r.is_archived = 0
  GROUP BY a.id
  ORDER BY a.name
`).all();
console.table(rows);
db.close();
