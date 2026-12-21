# Zociowl Plan

A calm content planner for digital marketing agencies. Plan every client's posts, get approvals and tick off the day.

- `index.html` is the landing page.
- `app/` is the planner itself. Open `app/index.html` in a browser, no build step.

## What's in the planner

- **Today**: a daily checklist built from the plan (posts going out, approvals to chase, clients below target) plus the team's own routine.
- **Calendar**: month, week and list views. Drag posts between days.
- **Board**: Idea → In progress → With client → Approved → Posted.
- **Review**: clients flip posts from Pending to Approved, or request changes with a note.
- **Clients**: colour, platforms, posts per week, posting days and times, brand voice and usual hashtags.
- **Post editor**: live preview per platform, character limits, next free slot, repeat posts, comments with team-only notes.

## Where data is saved

Opened from this repo (or GitHub Pages), the planner saves to the browser's local storage and starts with sample clients and posts.

The version hosted on Claude also shares data with the team, supports image and video uploads, and writes captions with AI. Those features need Claude's page runtime and switch off automatically here.

## Publish with GitHub Pages

Settings → Pages → Deploy from branch → `main` / root. The landing page is the site home and the planner is at `/app/`.
