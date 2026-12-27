# Blotter, your trade journal

A journal you fill in mostly by tapping. You seal the ticket before the trade, add the result after, and it does the counting.

It runs on your PC with no internet, or online from your phone with a private GitHub repo as the database. It never calls an AI, so it costs no credits to use.

## 1. Run it on your PC

1. Install Node.js (the LTS version from nodejs.org). Version 18 or newer.
2. Unzip this folder.
3. Windows: double-click `start.bat`. Anywhere else: open a terminal in the folder and run `node local.js`.
4. Open http://localhost:3000.

There is nothing to `npm install`. Entries are saved in a `local-data` folder, one file per month. Close the window or press Ctrl+C to stop.

Just trying it out? Use a private (incognito) window, then delete `local-data` before you start for real.

## 2. Put it online for your phone

You need two GitHub repos, one token and a free Vercel account.

**a. Create the repos**

- `trade-journal-data`: **Private**, and tick "Add a README file". Your journal lives here. The app refuses to write if this repo is public.
- `fantastic-blotter`: the app's code.

**b. Upload the code** to `fantastic-blotter` (on GitHub: "Add file", then "Upload files", and drag in everything from the unzipped folder). Never upload `.env` or `local-data`.

**c. Make a token** at https://github.com/settings/personal-access-tokens/new

- Repository access: "Only select repositories", then `trade-journal-data`.
- Permissions: Repository permissions, Contents, **Read and write**.
- Expiration: pick a long one and write the date down.
- Copy the token. GitHub shows it once.

**d. Deploy on Vercel**: Add New, Project, import `fantastic-blotter`. Leave the framework as "Other". Add these environment variables, then Deploy.

| Name | Value |
| --- | --- |
| `GITHUB_TOKEN` | the token |
| `GITHUB_REPO` | `Felixkfantastic/trade-journal-data` |
| `APP_PASSCODE` | a phrase of 12 or more characters that nobody would guess |

**e. On your phone**, open the Vercel address, tap "Passcode needed", type the passcode and save. It should say "Synced".

Then add it to your home screen. Android Chrome: menu, "Add to Home screen". iPhone Safari: Share, "Add to Home Screen".

**When the token expires** the app says GitHub rejected it. Make a new one, replace `GITHUB_TOKEN` in Vercel and redeploy. Nothing is lost: unsent tickets wait on the phone.

## 3. Move what you logged on the PC

1. PC app: Setup, "Download backup".
2. Online app: Setup, "Restore from a backup file".

After that, use the online address on both devices. It is the simplest way to keep one journal.

To have `node local.js` write to the same GitHub journal instead, copy `.env.example` to `.env` and fill it in.

## 4. Using it

| When | What you do |
| --- | --- |
| Sunday | Set bias for the week |
| Before a trade | Tap through the ticket, type your reason, **Seal ticket** |
| You pass on a setup | Choose "Skipping it" and say why |
| After it closes | Tickets, open it, add the result |
| Any time | Numbers: win rate, 1R against 2R, pullback against continuation, feelings, fees and payouts |
| 25 December 2027 | Numbers, "This year". That is your wrapped |

- A sealed ticket cannot be edited. A typo can be voided in the first 10 minutes, and the voided copy stays on record.
- Tickets logged after the fact are marked "Late" and left out of your win rate.
- Your rules (most $120 a trade, $130 a day, half risk at 5% drawdown, one trade a day, no Thursdays) warn you but never block. Change them in Setup.
- "Copy summary" on Numbers gives you text to paste into a chat when you want a second opinion.
- Download a backup once a month.

## 5. How it works, for changing it later

Most important first.

**Path of a ticket:** screen (`app.js`), phone storage (`store.js`), `POST /api/entries` (`handler.js`), merge rules (`merge.js`), month file on disk or GitHub (`storage.js`). It is saved on the device first, so no signal means it waits and sends later.

| File | What it does |
| --- | --- |
| `lib/merge.js` | What the server accepts (`validate`) and how copies combine (`merge`, `apply`). The pre-trade half is never overwritten |
| `lib/storage.js` | `fileStore` (PC) and `githubStore` (online). Retries if two saves clash |
| `lib/handler.js` | The one API: `GET` returns the journal, `POST` saves. Checks the passcode |
| `api/entries.js` | Vercel function that connects the API to GitHub |
| `local.js` | The PC server. Do not rename it to `server.js`: Vercel would treat that as the whole backend |
| `public/core.js` | Trade maths, your rules, statistics. No screen code, so it can be tested |
| `public/store.js` | Keeps entries on the device and syncs them |
| `public/app.js` | The screens: New, Ticket, Tickets, Numbers, Setup (routes `#/new`, `#/t/<id>` and so on) |
| `public/styles.css` | The look. Six colours at the top restyle everything |
| `public/sw.js` | Lets the app open with no signal |
| `public/index.html`, `manifest.webmanifest`, `icons/`, `fonts/` | The page shell and home-screen app |
| `vercel.json` | Security headers, and tells Vercel to serve `public/` |
| `test/blotter.test.js` | Run with `node --test` |

**Where to change things**

- New checklist line: `CHECKS` in `core.js`.
- New feeling or skip reason: `OPTIONS` in `app.js`.
- New statistic: `stats` in `core.js`, then show it in `numbersScreen`.
- New pair: `PAIRS` in `core.js`. The pip and dollar maths assume pairs quoted in dollars with 4 decimals (like GBPUSD). Gold or yen pairs need new maths first.
- After an update, open the app twice to see the new version.

**Outside services and libraries:** GitHub's Contents API (storage, with full history) and Vercel Functions (hosting). No code libraries and no CDNs. The fonts, Besley and Libre Franklin, are included under the SIL Open Font License.

**Data format:** `data/2026-12.json` holds `{ "entries": { "<id>": entry } }`. Ids start with `t` (trade), `b` (weekly bias), `s` (rules) or `m` (fee or payout). A trade has `plan` (sealed), `result` (editable) and sometimes `void`.

**Safety:** the GitHub token stays on the server, never in the browser. The online API needs your passcode. Your phone keeps a copy of the journal and the passcode, so keep the phone locked.
