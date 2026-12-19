# Clinket Lead Control Center

A web app for the team to find, rank, map and work the service-provider leads collected by the Grok scraper bot.

- **Ontario, Canada**: 122,391 providers (YellowPages, business websites, BBB)
- **India**: 89,968 providers (Gujarat Google Places with exact coordinates, the researched Ahmedabad master, and the India v2 directory/registry set, merged and de-duplicated)

## Run it

```bash
npm install
npm run build:data   # only needed when the raw data changes (~20 s)
npm run dev          # open the URL it prints
```

`build:data` reads straight from `../Grok-bot-data/Grok-bot-data` (the original zips) and `../geo-reference` (GeoNames postal-code and city files, CC BY 4.0) and writes `public/data/`. That folder is git-ignored: lead data never goes into the repo.

Without a `.env.local`, the app runs fully local (data from `public/data/`, progress saved in the browser).

## What's in it

A short welcome tour shows on first visit (reopen it with **How it works** in the top bar).

| Tab | Use it to |
|---|---|
| **Today** | Your numbers for the week, **your list** (with distance from your area), and the closest untouched leads **near your area** on a small map. *Add 10 best* / *Add 10 nearest* fill your list. |
| **Nearby** | Pick a neighbourhood, postal code, business or your current location, choose a radius (1–25 km) and get the closest leads with distances, next to a map. Click the map or drag the pin to move. |
| **Map** | All leads by area (darker = better). Toggle tiers, switch Light/Streets, names appear when zoomed in. Hand out the best leads in an area to a team member. |
| **All leads** | Search, sort and export the full list. Select rows to add them to someone's list. |
| **Pipeline** | Everyone's leads in 5 columns: To contact → Contacted → Interested → Signed up, plus Closed. Drag cards to move them. |
| **Profiles** (landing page) | Put businesses on Clinket using the details we already have, without contacting them. **Start next profile** picks the best business nobody is working on and marks it as yours (teammates see it's taken), then the details panel walks you through it: copy the details, create the profile in Clinket, paste the Clinket ID, press **Done, it's on Clinket**. Every step has Undo. The tab shows the team's weekly goal, who is adding what right now, and lists for My list, To add, Being added, Unfinished, On Clinket and Not adding. To add starts with businesses that have their own email or mobile; ones marked *Landline or shared* come after. **Work on** picks a city and a category (e.g. Hamilton + Plumbing) and shows 25 at a time with logo, website, email and phone; once you've made the profile in Clinket's business app, press **Mark as added**. **Take these 25** puts the page into your **My list**: teammates see those businesses as taken (amber hourglass), *Next in my list* works through them, and **Move to** (on a row, or on a selection) puts businesses in any other list, with Undo. **Add filter** adds filter tags; click a tag to remove it. A hold lasts 3 days (renewed when you open one), then the business is free for anyone again. |
| **Insights** | Charts for planning: where the best leads are (city × category), category and city breakdowns, data coverage. |

**Clinket profile mark:** everywhere a business appears (lists, table, pipeline cards, map, details panel) it carries the same mark: green Clinket mark = on Clinket, amber hourglass = being added, blue pencil = unfinished, grey mark = not on Clinket yet. On the map, businesses on Clinket get a green ring. The sidebar has a *Clinket profile* filter.

**Working a lead:** open it, then (1) Call, WhatsApp or Email with the intro message pre-filled, and (2) tap what happened: *No answer*, *Call back later*, *Interested*, *Signed up*, *Not interested* or *Wrong number*. Follow-up reminders are set automatically and come back on Today when they're due.

**Filters** (on every tab except Today): search, quick lists, category and city, with the rest under "More filters". Drag the sidebar edge to resize it (double-click resets the width), or hide it with the panel button.

## Lead score (0–100)

Points for: reachability (phone, mobile, email, website, social), profile completeness (completeness, hours, owner), public rating (unknown counts as half), and fit with the plan (focus categories and focus cities or localities). Possible duplicates and shared phone numbers are penalised. Tiers: **A Hot ≥ 60, B Warm ≥ 48, C Cool ≥ 38, D Cold**.

Every weight, category priority, focus city/locality and tier cut-off can be changed under **Settings → Lead scoring**. The defaults come from the plans in the data folder:
- Ontario: Clinket's live categories (Salon & Beauty, Wellness, Tutoring, plus Cleaning) in Hamilton and Toronto.
- India: the Ahmedabad GTM pilot (beauty, electrician, plumber, cleaning) with the Bopal, South Bopal and Shela micro-market. Hospitals and clinics are set to low priority.

## Team setup: GitHub Pages + Supabase

The website (GitHub Pages) only serves the app itself. Lead data and everyone's progress live in Supabase, behind sign-in. Nothing scraped is in this repo or on the site, so the repo can be public: someone with the repo or the site address gets no data without a team login.

| Piece | Where |
|---|---|
| App | GitHub Pages, built by `.github/workflows/deploy.yml` on every push to `main`. The build fails if any lead data would end up in the site. |
| Sign-in | Email + password. Sign-up is off; admins create, reset and remove accounts in the Supabase SQL Editor (`supabase/team.sql`). No emails are sent. |
| Lead data | Private Storage bucket `lead-data`, readable only by signed-in team members |
| Progress | Table `lead_progress`: one row per lead touched (outreach and Clinket profile), live to everyone. |
| Change log | Table `lead_progress_log`: every change ever made (who, when, before, after). Append-only, so anything can be put back. |
| Shared settings | Table `app_settings` (scoring, intro message, weekly profile goal), with its own log |

**How saving works:** every change is stored in the browser first and sent to Supabase within a second; if the network drops, it waits and retries (the badge in the top bar says *Saved*, *Saving…* or what's wrong). Screens catch up after a lost connection. If two people change the same business, the newer change wins and both history notes are kept; a late change from an offline laptop never overwrites a newer one, and it's still kept in the log.

One-time setup:
1. **Supabase → SQL Editor:** run `supabase/schema.sql`, then `supabase/team.sql`, then `supabase/migrations/002_go_live.sql`. Then add yourself:
   `select add_teammate('you@example.com', 'Your Name', 'a-strong-password', 'admin');`
2. **Supabase → Authentication → Sign In / Providers:** keep *Allow new users to sign up* off. Under *Email*, set the minimum password length to 10 or more.
3. **Upload the data:** copy `.env.example` to `.env.local` and fill in the URL, publishable key and secret key. Then run `npm run build:data && npm run upload:data`. Re-run whenever the data changes.
4. **GitHub → Settings → Pages:** Source = GitHub Actions. The site is then at `https://<owner>.github.io/clinket-leads-tracker/`.

**Backups and fixing mistakes**
- `npm run backup` saves a full copy of progress, the change log, settings and the team list to `backups/<date>/` on your computer (git-ignored). The Free plan has no automatic backups, so run it weekly.
- `supabase/recovery.sql` has ready-made queries: see a business's full history, put one business back the way it was at a time, reset its Clinket profile, undo everything one person did since a time, and take a snapshot inside the database.

Managing people (SQL Editor):
```sql
select add_teammate('asha@example.com', 'Asha', 'their-password');   -- add (or reset password)
select add_teammate('asha@example.com', 'Asha', 'pw', 'admin');      -- make admin
select remove_teammate('asha@example.com');                          -- remove
select email, name, role from team_members order by name;            -- who has access
```

Without Supabase, **Settings → Save & share** still exports and imports pipeline files.

## Logos and websites

The scraped data has almost no logos (a few hundred, all India), so logos come from a separate scraping run:

1. `npm run export:scrape -- ontario --city Hamilton --category plumbing --no-website` writes the businesses to look up to `enrich/to-scrape/` (lead_id, business, category, city, phone, website). Leave out `--city`/`--category` for everything. Without `--no-website` it only lists businesses that have a website; with it, also those without one (the run looks for their site first).
2. The scraping run returns `enrich/<dataset>-logos.csv` with columns `lead_id,website,logo_url` (more columns are ignored). Any file in `enrich/` whose name starts with the dataset id is read.
3. `npm run build:data && npm run upload:data`. A logo from the file replaces ours; a website only fills a gap, and a listed site noted as down or belonging to another business is dropped (not when the note only says no response or server error, since that can be temporary). Logos with `confidence` low are skipped; white ones (`logo_bg` dark) get a dark background. Files with "photos" in the name (`lead_id,photo_url,service,caption,confidence`) add photos of a business's work, shown by service in the details panel (up to 12 each, `confidence` low skipped, filter **Has work photos**). Logo URLs go in `<dataset>-logos.json` in the private bucket.

`enrich/` is git-ignored like the rest of the lead data. Logos are shown straight from the business's own site (the page's CSP allows images from any https address), with initials when there is none.

## Data notes

- Only the Gujarat Google Places records came with coordinates. Everything else is placed by postal code (most Ontario leads), locality, or city centre. Approximate points are spread slightly so they don't stack, and each lead shows its map accuracy.
- India sources overlap: records are merged when phone, website or name match in the same city, and phone or website matches also need similar names.
- Not used: old run reports and single-business product catalogs (not leads).
