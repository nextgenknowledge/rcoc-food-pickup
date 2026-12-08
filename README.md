# RCOC Food Pickup

A "reverse DoorDash" for the **Ridgewood Community Outreach Club**. People with extra food schedule a
pickup time and place. Club members claim the pickup, collect the food, and take it to
**Families for Families in Wyckoff**. Pickups are limited to 5 miles from Ridgewood High School.

Plan and design notes: https://claude.ai/artifact/D3Vnuj3uRqVEsTSzHPvW6N

## What's here

```
site/            the website (plain HTML/CSS/JS, no build step)
  index.html     donor form
  status.html    donor's private status page (link is emailed to them)
  board.html     member board: claim, picked up, delivered
  config.js      settings: API URL, Google client ID, school, radius
  common.js      shared helpers, API client, demo-mode backend
apps-script/
  Code.gs        backend: saves to the Google Sheet, checks the 5-mile area, sends emails, timed jobs
  appsscript.json
```

## Try it now (demo mode)

With `API_URL` empty in `site/config.js`, the site runs on made-up data stored only in your browser.
Nothing is sent anywhere. Serve the `site` folder with any static server and open it, for example:

```bash
cd site && python3 -m http.server 8000
```

Then open http://localhost:8000 (donor form) and http://localhost:8000/board.html (member board, "Continue as a demo member").
In demo mode an address containing the word "far" pretends to be outside the 5-mile area.

## Going live (about 30 minutes, free)

Use the club's or advisor's Google account for all of this, ideally a school account, so it can be handed down.

### 1. Google Sheet + backend
1. Create a Google Sheet named **RCOC Food Pickups**.
2. **Extensions > Apps Script**. Replace `Code.gs` with `apps-script/Code.gs`.
   In Project Settings, tick "Show appsscript.json" and replace it with `apps-script/appsscript.json`.
3. Check `CONFIG` at the top of `Code.gs`, especially `SCHOOL_ADDRESS`.
4. Pick `setup` in the function menu and click **Run**. Approve the permissions (Sheets, Gmail, Drive, Maps, external requests).
   This makes the **Pickups** and **Members** tabs, adds you as an officer, and sets up the hourly job and the 7 am digest.
5. In the **Members** tab, add one row per member: `Email`, `Name`, `Role` (`member` or `officer`), `Active` (`yes`/`no`).
   Officers get new-request alerts and the morning digest, and can see every pickup's details.
6. **Deploy > New deployment > Web app**. Execute as: **Me**. Who has access: **Anyone**. Copy the URL (ends in `/exec`).

### 2. Member sign-in (Google)
1. Go to https://console.cloud.google.com, create a project (e.g. "RCOC Food Pickup").
2. **APIs & Services > OAuth consent screen**: External, app name "RCOC Food Pickup", your email. Publish it.
3. **Credentials > Create credentials > OAuth client ID > Web application**.
   Under *Authorized JavaScript origins* add where the site lives, e.g. `https://YOUR-NAME.github.io` and `http://localhost:8000` for testing.
4. Copy the client ID.

### 3. Connect and publish
1. In `site/config.js` set `API_URL` (step 1.6) and `GOOGLE_CLIENT_ID` (step 2.4).
2. In `Code.gs` set `GOOGLE_CLIENT_ID` to the same value and `SITE_URL` to the site's address (ending in `/`).
   Then **Deploy > Manage deployments > edit > New version** so the URL stays the same.
3. Push this repo to GitHub and set **Settings > Pages > Source** to **GitHub Actions**.
   `.github/workflows/pages.yml` then publishes the `site` folder on every push to `main`.

## How it works

- **Donor form** checks the address with Google Maps (built into Apps Script) and rejects anything over 5 miles from school.
  Windows are 30 minutes to 2 hours, 8 am to 7 pm, up to 14 days ahead. Food that needs to stay cold must be a hand-off.
- **Statuses:** Open → Claimed → Picked up → Delivered, or Cancelled (by donor) / Expired (nobody claimed it in time).
- **Emails** go to the donor at each step and to officers for new requests and released pickups.
- **Hourly job:** reminds the member about an hour before their window, expires missed pickups and tells the donor,
  and clears donor contact details 30 days after a pickup is finished.
- **7 am digest** to officers: today's pickups and anything unclaimed in the next 3 days.
- **Privacy:** the board shows only town and distance until a member claims a pickup. Donor status links use a random token.
  Photos go to a private Drive folder and are shared by link only with the claiming member.

## Limits to know
- Apps Script free quotas: about 100 emails a day on a personal account, 1,500 on a school Workspace account.
- Google Maps geocoding in Apps Script has a daily quota that's far above what a club will use.
