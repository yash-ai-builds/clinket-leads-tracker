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
| **Today** (landing page) | Your numbers for the week, **your list** (with distance from your area), and the closest untouched leads **near your area** on a small map. *Add 10 best* / *Add 10 nearest* fill your list. |
| **Nearby** | Pick a neighbourhood, postal code, business or your current location, choose a radius (1–25 km) and get the closest leads with distances, next to a map. Click the map or drag the pin to move. |
| **Map** | All leads by area (darker = better). Toggle tiers, switch Light/Streets, names appear when zoomed in. Hand out the best leads in an area to a team member. |
| **All leads** | Search, sort and export the full list. Select rows to add them to someone's list. |
| **Pipeline** | Everyone's leads in 5 columns: To contact → Contacted → Interested → Signed up, plus Closed. Drag cards to move them. |
| **Setup** | Create Clinket accounts in the admin suite from the data we already have, without contacting the business. Queues: *Ready to set up* (unique email or mobile), *Check first* (landline or shared contact), *In progress*, *Live*, *Skipped*. Each lead shows the “Add a provider” fields ready to copy; mark it *Account created → Profile filled → Live on Clinket* and paste its Clinket ID. Export a CSV for *Provider import*. |
| **Insights** | Charts for planning: where the best leads are (city × category), category and city breakdowns, data coverage. |

**Working a lead:** open it, then (1) Call, WhatsApp or Email with the intro message pre-filled, and (2) tap what happened: *No answer*, *Call back later*, *Interested*, *Signed up*, *Not interested* or *Wrong number*. Follow-up reminders are set automatically and come back on Today when they're due.

**Filters** (on every tab except Today): search, quick lists, category and city, with the rest under "More filters". Drag the sidebar edge to resize it (double-click resets the width), or hide it with the panel button.

## Lead score (0–100)

Points for: reachability (phone, mobile, email, website, social), profile completeness (completeness, hours, owner), public rating (unknown counts as half), and fit with the plan (focus categories and focus cities or localities). Possible duplicates and shared phone numbers are penalised. Tiers: **A Hot ≥ 60, B Warm ≥ 48, C Cool ≥ 38, D Cold**.

Every weight, category priority, focus city/locality and tier cut-off can be changed under **Settings → Lead scoring**. The defaults come from the plans in the data folder:
- Ontario: Clinket's live categories (Salon & Beauty, Wellness, Tutoring, plus Cleaning) in Hamilton and Toronto.
- India: the Ahmedabad GTM pilot (beauty, electrician, plumber, cleaning) with the Bopal, South Bopal and Shela micro-market. Hospitals and clinics are set to low priority.

## Team setup: Netlify + Supabase

The hosted version keeps the lead data and everyone's progress in Supabase, behind sign-in. Netlify only serves the app itself, and lead data is never in this repo, so nothing scraped is public.

| Piece | Where |
|---|---|
| App | Netlify, built from this (private) repo on every push to `main` (see `netlify.toml`). |
| Sign-in | Email + password. Admins create accounts in the Supabase SQL Editor (`supabase/team.sql`). No emails are sent. |
| Lead data | Private Storage bucket `lead-data` (team members only) |
| Progress | Table `lead_progress`: one row per lead touched (outreach status and Clinket setup stage), live updates to everyone. Newest change wins; edits made offline are queued and sent later. |
| Shared settings | Table `app_settings`: scoring weights and intro message |

One-time setup:
1. **Supabase → SQL Editor:** run `supabase/schema.sql`, then `supabase/team.sql`. Then add yourself:
   `select add_teammate('you@example.com', 'Your Name', 'a-strong-password', 'admin');`
   (Set up before the Setup tab existed? Run `supabase/migrations/001_clinket_setup.sql` once.)
2. **Supabase → Authentication → Sign In / Providers:** turn off *Allow new users to sign up*.
3. **Upload the data:** copy `.env.example` to `.env.local` and fill in the URL, publishable key and secret key. Then run `npm run build:data && npm run upload:data`. Re-run whenever the data changes.
4. **Netlify:** import this repo, and under *Environment variables* set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the publishable key), plus `VITE_CLINKET_ADMIN_URL` if the admin suite isn't the dev one. Build settings come from `netlify.toml`.

Managing people (SQL Editor):
```sql
select add_teammate('asha@example.com', 'Asha', 'their-password');   -- add (or reset password)
select add_teammate('asha@example.com', 'Asha', 'pw', 'admin');      -- make admin
select remove_teammate('asha@example.com');                          -- remove
select email, name, role from team_members order by name;            -- who has access
```

Without Supabase, **Settings → Save & share** still exports and imports pipeline files.

## Data notes

- Only the Gujarat Google Places records came with coordinates. Everything else is placed by postal code (most Ontario leads), locality, or city centre. Approximate points are spread slightly so they don't stack, and each lead shows its map accuracy.
- India sources overlap: records are merged when phone, website or name match in the same city, and phone or website matches also need similar names.
- Not used: old run reports and single-business product catalogs (not leads).
