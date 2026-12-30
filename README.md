# BrokeUp - Brokerage Update

A private website for viewing mutual fund brokerage rates taken from AMC circulars.

- **Admin ID:** view everything, plus Data Management (upload the quarter's files and click Update Now).
- **User ID:** view, search and export only. The server refuses every admin action.

See `DEPLOYMENT_GUIDE.md` for setup.

## How it works

- The server (Node 24, Express) reads PDF, Excel and CSV files with fixed rules. No AI is used.
- Data lives in a local SQLite file. When `DATABASE_URL` is set, a full copy is saved to Postgres after every admin change and restored on startup, because free hosts wipe their disk.
- Brokerage files, the database and the IDs are never stored in this repository.

## Commands

- `npm ci` then `npm run build`: install and build
- `npm start`: run at http://127.0.0.1:3456
- `npm test`: run all checks against a temporary database
- `npm run seed-cloud`: copy the starting data to the online database (once)

## GST rule (no calculations)

- Both rates given: show both.
- Only one given: show it, and a dash for the other.
- GST not mentioned: show as INCL. GST (ASSUMED).
- GST is never calculated or estimated.