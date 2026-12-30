# Putting BrokeUp online

**GitHub** keeps the code. **Render** runs the app and gives you the link. **Neon** keeps the data safe.
No Azure, no OneDrive connection, and nobody's laptop needs to stay on.

Before starting, get your team head's OK for the brokerage data being stored with Neon and Render.

## One-time setup

1. **GitHub:** create a repository in the company account and upload the code. Never upload `data`, `uploads` or `.env`.
2. **Neon** (neon.com): create a free account and a project. Choose the Singapore region. Copy the **connection string**.
3. **Starting data:** on the laptop, copy `.env.example` to `.env`, paste the connection string after `DATABASE_URL=`, put a long random text (32 characters or more) after `DATA_KEY=`, and run `npm run seed-cloud`.
   Then remove the connection string from `.env`, so laptop tests never touch the live data.
4. **Render** (render.com): create a free account, choose **New > Blueprint**, and select the GitHub repository.
   Render asks for four values: `ADMIN_ID`, `USER_ID`, `DATABASE_URL` and `DATA_KEY` (exactly the same key as in step 3).
5. Open the link Render gives you and test both IDs.

Use long IDs that are hard to guess. The link is on the internet, so the IDs are what protect the data.

## Every quarter (admin)

1. Open the link and enter the Admin ID.
2. Open **Data Management**, select the files, then fill in the date, month and year. Keep the AMC name in each file name.
3. Choose **Start a new quarter**, **Add a missed file to the current quarter**, or **Redo the current quarter** (after a mistake: upload all files again).
4. Click **Update Now** and wait for the message that the new data is live for everyone.

If a file could not be read, the page names it and says why. The other files are still published.

AMCs without a file in a new quarter are shown as UNDEALT. If a file was missed or failed, upload just that file and choose **Add a missed file to the current quarter**. The other AMCs stay as they are.

## Historical Data (admin)

Open **Data Management > Historical Data**, choose an earlier date, then an AMC or fund type, to see it beside the current rates.
**Go live** adds that date as a column on the main page for everyone. **Remove from main page** takes it away.
Starting a new quarter also takes it away, so the main page always begins with only the newest rates.

## Good to know

- On the free plan the app sleeps after about 15 minutes without visitors. The next opening can take about a minute.
- To change an ID, the admin opens **Control** in the app. The old ID stops working at once and people using it are signed out.
- **Forgot a changed ID?** In Render, open **Environment** and set `ADMIN_ID` (or `USER_ID`) to a value it did not have before. That new value then works.
- The last 15 versions of the data are kept in Neon, encrypted with `DATA_KEY` before they leave the app. Neon cannot read them.
- **Keep a safe copy of `DATA_KEY`** and do not change it in Render. Without it the online data cannot be opened, and the app will not start. If it is ever lost, set a new key and store the data again from the laptop with `npm run seed-cloud -- --replace`, then upload any newer quarters again.