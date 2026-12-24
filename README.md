# Stash Ideas

A calm content planner for digital marketing agencies. Plan every client's posts, get approvals and tick off the day.

Runs as one Cloudflare Worker with a D1 database at **https://plan.falsewinger.com**.

## What people can do

- **Accounts:** sign up with email and password, or continue with Google.
- **Planners:** every account gets a planner and can create more, one per agency or team. Switch between them from the account menu.
- **Teams:** the owner invites people with a link (single use, 7 days). Everyone in a planner shares the same clients, posts, comments, approvals and daily checklist. Changes reach others within about 15 seconds.
- **Password resets:** no emails yet, so a planner's owner makes a one-time reset link for a member from Team and settings (works for 24 hours and signs that person out everywhere). An owner can only do this for people who aren't in anyone else's planner.

## Pages

| Address | What it shows |
| --- | --- |
| `/` | Landing page |
| `/signup`, `/login` | Create an account, sign in |
| `/invite/{token}`, `/reset/{token}` | Accept an invite, set a new password |
| `/overview` | Today's posts, follow-ups and the team's daily routine |
| `/calendar`, `/board`, `/review`, `/status`, `/clients` | The planner's main screens |
| `/work`, `/{client}/work` | Tasks, a timer and time log, projects and team notes |
| `/{client}`, `/{client}/calendar`, `/{client}/board`, `/{client}/review` | One client's pages, e.g. `/monsoon-coffee-co/calendar` |
| `/team` | Planner name, people, invite links, your account |

## Work

Tasks, time, projects and notes are documents in the `work` collection, told apart by `kind`. Work → Projects → **Import from Zociowl Report** loads the file downloaded from the report dashboard's Settings. Clients are matched by name, and importing the same file twice makes no copies.

## Files

- `src/worker.js`: the Worker. Serves the pages, the `/api/*` endpoints and Google sign-in.
- `migrations/`: the D1 tables (users, sessions, planners, members, invites, resets, docs).
- `public/index.html`: landing page.
- `public/app.html`: the planner. The Worker serves it for every planner address.
- `public/fonts/`, `public/assets/`, images: shared by both pages.

No build step: `wrangler` bundles `src/worker.js` and uploads `public/` as static assets.

## Run it locally

```sh
npm install
npm run dev        # applies migrations to a local database and starts http://localhost:8787
```

## Deploy to plan.falsewinger.com

1. Create the database and copy its id into `wrangler.jsonc` (`database_id`):
   ```sh
   npx wrangler d1 create stash-ideas
   ```
2. Deploy (applies migrations, then uploads the Worker):
   ```sh
   npm run deploy
   ```
   `wrangler.jsonc` attaches the Worker to `plan.falsewinger.com` as a custom domain. falsewinger.com must be a zone in the same Cloudflare account. Delete any existing DNS record for `plan` first, and turn off GitHub Pages for this repo so it doesn't claim the domain.

### Google sign-in (optional)

The Google button only appears once both values are set.

1. In Google Cloud Console, create an OAuth client of type **Web application**.
   - Authorised JavaScript origin: `https://plan.falsewinger.com`
   - Authorised redirect URI: `https://plan.falsewinger.com/auth/google/callback`
   - Publish the OAuth consent screen (a consent screen in "Testing" only lets listed test users sign in).
2. Put the client ID in `wrangler.jsonc` under `vars.GOOGLE_CLIENT_ID`.
3. Store the secret: `npx wrangler secret put GOOGLE_CLIENT_SECRET`
4. Deploy again.

For local testing, put both values in a `.dev.vars` file (it's git-ignored) and add `http://localhost:8787/auth/google/callback` as a redirect URI.

## Security notes

- Passwords: PBKDF2-SHA256, 100,000 iterations, random salt per user.
- Sessions: random 256-bit tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; only a SHA-256 hash is stored. 30 days.
- Sign-in attempts: 10 failures per email in 15 minutes, then a pause.
- Every planner request checks membership; owner-only actions check the role. Writes from other sites are refused.
- Invite and reset tokens are single use and stored hashed.

## Not built yet

Email (password reset, invites), image uploads and AI captions in this version (they work in the Claude-hosted copy), auto-publishing, and deleting an account.
