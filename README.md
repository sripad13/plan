# Stash Ideas

A calm content planner for digital marketing agencies. Plan every client's posts, get approvals and tick off the day.

Live at **https://plan.falsewinger.com**

## Pages

| Address | What it shows |
| --- | --- |
| `/` | Landing page |
| `/overview` | Today's posts, follow-ups and the team's daily routine |
| `/calendar` | Month, week and list views for all clients |
| `/board` | Idea → In progress → With client → Approved → Posted |
| `/review` | Posts waiting for client approval |
| `/clients` | Every client and their settings |
| `/{client}` | One client's overview, e.g. `/monsoon-coffee-co` |
| `/{client}/calendar`, `/{client}/board`, `/{client}/review` | One client's calendar, board and review |

A client's address comes from its name and can be changed in the client's settings.

## How the files fit together

- `index.html` is the landing page.
- `404.html` is the planner. Static hosts serve it for every address that isn't a real file, which is what makes `/calendar` and `/{client}/calendar` work with no server code. Its `<base href="/" data-paths>` tag switches the planner to real addresses.
- `fonts/`, `sample.json` and the squirrel images (`logo.png`, `favicon.png`, `favicon.ico`, `apple-touch-icon.png`, `stashirl-512.png`) are used by both pages. `assets/shots/` holds the landing page screenshots.
- `app/` only redirects the old `/app/` link to `/overview`.
- `CNAME` sets the custom domain for GitHub Pages.

There is no build step.

## Hosting on plan.falsewinger.com

**GitHub Pages:** Settings → Pages → Deploy from a branch → `main` / root. The `CNAME` file sets the domain. Then add a DNS record for `plan.falsewinger.com`: type `CNAME`, value `sripad13.github.io`. If the DNS is on Cloudflare, set the record to "DNS only" until GitHub has issued the HTTPS certificate.

**Cloudflare Pages** also works: connect this repo, no build command, output directory `/`, then add `plan.falsewinger.com` as a custom domain.

On both hosts the planner pages are served from `404.html`, so the browser receives a 404 status for them even though the page works normally.

## Where data is saved

Opened from this site, the planner saves to the visitor's own browser and starts with sample clients and posts. The version hosted on Claude also shares data with the team, supports image and video uploads, and writes captions with AI. Those need Claude's page runtime and switch off automatically here.
