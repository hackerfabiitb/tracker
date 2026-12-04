# HackerFab Tracker

The HackerFab team's task tracker, at **https://tracker.hackerfabiitb.org**.
Tasks live in projects, projects live in groups, and each group gets its own
kanban-style board split by priority.


## Stack

- SvelteKit 2 with Svelte 5 runes, built by Vite
- Hosted on Vercel (free Hobby plan) via `@sveltejs/adapter-vercel`
- Data in Upstash Redis (free tier), same setup as the inventory app

## Data model

```
group            e.g. "Lithography" -- id is a slug of the name, used in board URLs
  └── project    e.g. "Mask aligner" -- id is a UUID
        └── task title, priority, due, notifyAt, createdAt, completed, notes
```

Every group has a project named MISC, where a task lands when its group is
picked without choosing a project. The server adds one (first in the group)
to any group without it, the first time the tree is read and whenever a group
is created.

Priority is one of `urgent`, `high`, or `low`. A task is done when `completed`
holds an ISO timestamp, and open when it is `null`. `due` and `notifyAt` are an
ISO timestamp, or a bare local date `YYYY-MM-DD` when no time of day was
picked (`src/lib/datetime.js` reads both; a bare date is overdue once that day
is over). A past-due date shows struck through in red.

The whole tree is one JSON document in Redis under `tracker:data`, with a
counter in `tracker:version`. Every write is a compare-and-set against that
counter (a small Lua script in `src/lib/server/store.js`), so two people saving
at the same moment never overwrite each other. The loser retries on fresh data.

## How state flows

The server loads the full tree in `src/routes/+layout.server.js` and hands it to
the client, where `src/lib/data-store.svelte.js` holds it. Pages update that
copy at once and send the change to the JSON API in the background, so the UI
never waits on a round trip. The tree is reloaded every 5 minutes and whenever
the tab comes back into view, which is how you see other people's changes; the
reload waits while you are typing or have a popup open.

## Using it

- **Table** (`/`): every task, sortable, with a fuzzy search box (fzf-style:
  letters in order, spaces between terms, best match first, matched letters
  highlighted; `/` jumps to it). Click a row to edit it in a popup; clicking
  outside the popup saves, Escape or Cancel discards. On phones the priority
  becomes the row's colour and group and project share a column.
- **Boards** (`/board/<group>`): a column per project and a row per priority.
  Drag cards by their six-dot grip, and on desktop drag project columns by
  theirs to reorder them. Due and notify dates are edited on the card.
- **Add** (`/add`): the same form as the popup. Dates use the browser's
  calendar and times an Android-style clock (hour, then minute, with AM/PM);
  the time is optional.
- **Undo**: Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes any change (`src/lib/history.svelte.js`).
  Each change keeps a copy of the tree; undo sends that copy to
  `PUT /api/data` along with the tree it expects to replace, and the server
  refuses (409) if anyone else has changed anything since, so one person's
  undo never wipes out another's work. The tab then reloads and its undo
  history starts over. A reload that brings in other people's changes clears
  it too.

## Auth

Since 2026-12-05, logging in is the shared hackerfab login at
auth.hackerfabiitb.org (served by the finances app, repo hackerfabiitb/finances),
the same account as finances and inventory. Accounts and their tracker access
are managed there (`npm run users -- role <username> tracker member|none`).

It sets `hf_auth` on `.hackerfabiitb.org`, an ES256-signed token valid for 12
hours (renewed quietly by the login for 30 days). `hooks.server.js` verifies it
with the login's public key and requires `roles.tracker`; without it, visitors
go to `https://auth.hackerfabiitb.org/login?next=<this page>`. `/logout` goes to
the login's logout, which ends the session in every app.

For local dev, run the finances app too (`npm run preview` there, on :8787) and
set `HF_AUTH_ORIGIN=http://localhost:8787`: cookies ignore the port.

## Configuration

See `.env.example`. On Vercel these go in Project → Settings → Environment
Variables; locally they go in `.env`.

| Variable | What |
| --- | --- |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash database REST credentials |
| `REDIS_PREFIX` | Optional key prefix, default `tracker:` |
| `HF_AUTH_PUBLIC_JWK` | Optional: the shared login's public key (else fetched from it) |
| `HF_AUTH_ORIGIN` | Optional: another login server (local dev) |

## Running locally

```sh
npm install
cp .env.example .env   # then fill it in
npm run dev
```

Local dev talks to whichever Redis database `.env` points at. If that is the
production database, you are editing the real data.

## Deploying

One-time setup:

1. **Redis.** In the Upstash console, create a Redis database (free tier).
   Copy the REST URL and token. (Sharing the inventory app's database also
   works, because every key here starts with `tracker:`.)
2. **Vercel.** Push this folder to a GitHub repo and import it in Vercel. The
   SvelteKit preset is detected automatically. Add the environment variables
   above, then deploy.
3. **Domain.** In Vercel, go to Project → Settings → Domains and add
   `tracker.hackerfabiitb.org`. In Squarespace, go to Domains →
   hackerfabiitb.org → DNS → Custom records and add the record Vercel shows,
   usually:

   | Host | Type | Data |
   | --- | --- | --- |
   | `tracker` | CNAME | `cname.vercel-dns.com` |

   Vercel issues the HTTPS certificate once DNS resolves.

After that, every push to the main branch redeploys.

## Backups

The "⬇ backup" button downloads the whole tree as `data-<timestamp>.json`.
Download one now and then. The Redis database is the only other copy.

## Routes

| Route | What it is |
| --- | --- |
| `/` | Every task across all groups, sortable, with a hide-done toggle |
| `/board/[groupId]` | One group's board, columns per project, rows per priority |
| `/add` | Quick-add form for a single task |
| `/logout` | Ends the session (via the shared login) |
| `GET /api/data` | The whole tree |
| `PUT /api/data` | Undo/redo: `{ groups, expected }`; 409 if the tree is no longer `expected` |
| `GET /api/backup` | The whole tree as a file download |
| `POST /api/groups`, `/api/projects`, `/api/tasks` | Create |
| `PATCH`, `DELETE /api/{groups,projects,tasks}/[id]` | Update, delete | (a group's `PATCH` also takes `projectOrder`, the board's column order)
