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
        └── task title, priority, due, notifyAt, createdAt, completed, notes,
                 assignees (login usernames), createdBy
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

## Assignees

A task's `assignees` are usernames from the shared login. The picker lists
everyone with a tracker role, which the tracker asks the login for at
`auth.hackerfabiitb.org/session/people?app=tracker` (with the visitor's own
token; cached 5 minutes). Anyone can add anyone; only the admins in
`TRACKER_ADMINS` (default `jaibellare`) can take someone off a task. The server
checks that on every write, undo included (403 otherwise). Deleting a task is
still open to all.

A task can also go to a group of people, stored as `@name`: `@all` (everyone
with tracker access) or a group listed in `src/lib/server/teams.js`. The
table highlights rows assigned to you, directly or through a group.

## History

Every save also pushes an entry onto the Redis list `tracker:log` (newest
first, capped at 20,000), in the same Lua script as the save itself.
`src/lib/server/changes.js` diffs the tree before and after, so an edit stores
only the fields it changed (before and after) and an add or delete stores the
whole task. An entry is a few hundred bytes. The History page (`/history`)
reads it.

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
| `TRACKER_ADMINS` | Optional: comma-separated usernames who may unassign people, default `jaibellare` |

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
| `/history` | Every change, newest first |
| `GET /api/history` | The change log: `?offset=&limit=` (max 500) |
| `/logout` | Ends the session (via the shared login) |
| `GET /api/data` | The whole tree |
| `PUT /api/data` | Undo/redo: `{ groups, expected }`; 409 if the tree is no longer `expected` |
| `GET /api/backup` | The whole tree as a file download |
| `POST /api/groups`, `/api/projects`, `/api/tasks` | Create |
| `PATCH`, `DELETE /api/{groups,projects,tasks}/[id]` | Update, delete | (a group's `PATCH` also takes `projectOrder`, the board's column order)
