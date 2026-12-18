# HUMANITY — Geography, every day

HUMANITY is a geography game platform with two core games:

- **Atlas Daily** — seven shared questions each UTC day, 25 seconds per question, one uninterrupted official attempt, optional hint, approved multilingual answer aliases, Discovery Levels and a global daily ranking.
- **Globe Rush** — live multiplayer geography rounds. Players pass the Atlas Orb by submitting a valid unused answer before the shared fuse expires. Includes Classic, Team Rush (two teams), Survival (rising difficulty and shorter fuses), Quick Play, Ranked, private rooms and quarterly seasons.
- **Explorer Profiles** — account XP and levels, playtime, Atlas Daily and Globe Rush results, achievements, daily streaks and unlockable planet avatars.
- **Account privacy controls** — signed-in players can export stored account/gameplay data or delete their account. Deletion removes sign-in identifiers and personal profile data while historical results may remain anonymised.
- **Public service status** — `/status.html` reports live API, database and daily-edition checks; `/privacy.html` explains current data controls.

The website is a static GitHub Pages frontend. The API and live WebSocket rooms run on Render with Neon PostgreSQL.

All globe illustrations use actual country polygon geometry from Natural Earth rather than hand-drawn continent shapes. The country data is bundled with the site and projected onto spherical SVG globes using D3's geographic projection tools. The bundled map is Natural Earth's 1:110m country layer, intended for global-scale displays. Globe Rush has its own original stone-archipelago waiting hub with real Earth globes and individual explorer platforms; it is not a pixel-for-pixel copy of another game's interface.

## Project layout

```text
/
  index.html
  atlas-daily.html
  globe-rush.html
  about.html
  status.html
  privacy.html
  404.html
  humanity-app.css
  humanity-growth.css
  humanity-status.css
  status.js
  styles.css
  app.js
  favicon.svg
  manifest.webmanifest
  sw.js
  backend/
    game-server.js
    party-server.js
    geography-engine.js
    schema-geography.sql
    game-engine.test.js
    package.json
```

## Current game rules

### Atlas Daily

- A new edition is keyed to the UTC date and is shared worldwide.
- The live catalogue contains more than 200 distinct question topics across continents, subregions, cities, capitals, landforms, landmarks, food, languages and culture. Six geography prompts and one culture prompt are selected per edition; the six geography topics are shuffled so the daily category mix is not fixed.
- A topic cannot reappear in the following 21 UTC editions. Selection remains deterministic per UTC date, so every player gets the same set for that day.
- Each question has a server-enforced 25-second answer window.
- Players can try as many answers as they like while the timer is active. Only an answer already in the approved answer set is accepted.
- One official attempt is allowed per account or persistent guest ID per UTC day. An interrupted run resumes at its saved question with its remaining timer, used hint and recorded answers intact; a completed run stays locked until the next UTC day. Past editions remain practice-only in the World Archive.
- One optional hint returns three approved example answers.
- The approved answer set is shown after each question.
- Scores are provisional during the UTC day. At rollover, the API uses the actual answer frequencies to finalise Discovery Points.
- Guests can play, but only completed account runs appear in official rankings.

### Globe Rush

- Quick Play and Ranked support 1v1, 3-player, 4–6-player and 8–10-player matchmaking groups.
- Team Rush splits casual matches into two balanced teams. A team wins when the opposing team has no active explorers left.
- Survival raises the category difficulty as rounds progress and reduces the shared fuse from 22 seconds towards an 8-second minimum.
- If an 8–10-player queue remains at six or seven explorers for 25 seconds, the waiting group is moved into a new flexible-size lobby and starts as a smaller match.
- Room seats use server-issued resume tokens. Brief disconnects can reconnect to the same room for up to 45 seconds, and the server removes abandoned seats after that grace period.
- Multiplayer actions, answers and chat messages have rate limits to reduce spam.
- Private rooms support 2–10 players.
- Every player shares the same category. An answer can only be used once until the Atlas Orb pops and a fresh category begins.
- The Atlas Orb has one server-controlled hidden fuse. By default it starts at a random **10–30 seconds** and keeps running while the Orb is passed between players.
- A valid, unused answer passes the Orb to the next active explorer without restarting the fuse. If fewer than **8 seconds** remain on a pass, the next holder receives the 8-second minimum.
- Invalid or duplicate answers do not pass the Orb or pause the shared fuse. The current holder can keep trying while the fuse runs.
- Rarer valid answers fill that player's bonus-heart meter. Reaching the meter threshold grants an extra heart up to the room's configured maximum.
- When the fuse expires, the Atlas Orb overloads and its current holder loses one heart. A player with no hearts left is eliminated. A new category and a fresh random fuse then begin for the remaining players.
- As the shared fuse runs low, the Atlas Orb grows and begins to shake. The server controls the holder, fuse, answer validation, hearts and elimination state for every player in the room.
- The live player list shows each explorer's heart count, turns taken, approved answers and score.
- The last active player wins.
- Ranked requires an account. A player's rating is soft-reset toward 1000 between quarterly seasons.

The default shared-fuse duration, heart limits and rarity-to-extra-heart balance are configured in `backend/party-server.js`; tune these against real playtests before treating them as a final competitive balance.

## Local development

Requires Node.js 20 or newer and a PostgreSQL database.

```bash
cd backend
npm install
DATABASE_URL="postgresql://..." npm start
```

The static frontend can be served from the repository root with any static file server. The homepage's fifteen ordered stylesheets are bundled into one application stylesheet to reduce render-blocking requests while preserving the original cascade. The Globe Rush Three.js runtime is loaded only when a visitor opens Globe Rush; Atlas Daily does not download the optional multiplayer 3D runtime during its first page load. The default frontend API URL is the existing Render service:

`https://humanity-api-jyk5.onrender.com/api`

For local development, update the `API` and `SOCKET_URL` constants at the top of `app.js` to your local API host.

Run backend tests:

```bash
cd backend
npm test
node --check game-server.js
node --check party-server.js
node --check geography-engine.js
```

## Render deployment

Use the existing HUMANITY Render API service, whose public origin is:

`https://humanity-api-jyk5.onrender.com`

Recommended service settings:

- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Runtime:** Node 20 or newer
- **Health Check Path:** `/api/health`

Required environment variables:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Existing Neon PostgreSQL connection string |
| `ALLOWED_ORIGINS` | `https://echoairgroup.github.io` |
| `SITE_URL` | `https://echoairgroup.github.io/HUMANITY/` |
| `PUBLIC_API_URL` | `https://humanity-api-jyk5.onrender.com` |
| `ADMIN_EMAILS` | Comma-separated email addresses allowed into the admin dashboard |
| `ENGINE_CRON_SECRET` | Long random secret used by the scheduled publisher |

Optional OAuth variables:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` — `https://humanity-api-jyk5.onrender.com/api/auth/google/callback`
- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET`
- `DISCORD_REDIRECT_URI` — `https://humanity-api-jyk5.onrender.com/api/auth/discord/callback`

Google and Discord OAuth are unavailable until their client credentials and callback URLs are configured in their respective developer consoles and added to Render.

The public interface is currently English. Do not advertise additional interface languages until every public page, gameplay message and account flow has been translated and reviewed. A dedicated private privacy contact channel must also be configured before a broad international launch.

On startup, the API runs the additive statements in `schema-geography.sql`. It creates HUMANITY game tables and adds the season-rating column if needed; it does not drop or rewrite the existing legacy cache tables.

## GitHub Pages

Publish the repository root using GitHub Pages. The default site URL expected by the OAuth redirect is:

`https://echoairgroup.github.io/HUMANITY/`

The frontend is intentionally independent of Render deployment, so the current live website remains unchanged until the rebuild is merged into the Pages publishing branch.

## Daily challenge scheduling

No external cron secret or GitHub Actions schedule is required. The API creates the current UTC edition on startup and checks the active edition on requests. The daily challenge is deterministic for its UTC date, so every player receives the same seven questions even when the free Render service has been idle and wakes on the next request.

## Geography and answer engine

The seed catalogue contains more than 200 distinct topics, including regional country and capital sets, major cities, rivers, mountain ranges, islands, lakes, deserts, seas, waterfalls, bridges, volcanoes, landmarks, food, snacks and languages. The static answer set is a starting point, not a claim that every possible answer has been manually enumerated.

Answer matching is Unicode-aware and accepts curated aliases, common international country-name variants and conservative spelling corrections. When a submitted name is not already in the approved bank, the server can check Wikidata for an exact entity label or alias, then validate the entity type and (where applicable) its geographic region before auto-approving it. Landlocked-country questions additionally require the candidate to be on the landlocked-country list. Unverified or ambiguous suggestions are sent to the Admin review queue rather than silently receiving ranked points. Approved answers are persisted in the existing Neon answer table and become available to future sessions.

The daily engine assembles a new shared combination from the expanded catalogue and keeps a 21-edition no-repeat window. Wikidata-backed verification adds valid, previously unlisted entities over time, but no finite dataset can honestly guarantee every historical name, local spelling, disputed boundary or regional food term. The review queue remains available for suggestions that cannot be confidently verified.

## International launch readiness

The public interface is currently English only. The country-name reference accepts multiple language labels, but that is not the same as a fully translated interface. Do not advertise additional interface languages until public pages, gameplay feedback, account flows, privacy information and moderation messages have been translated and reviewed.

The public `/status.html` page checks the active API instance, its database connection and the current seven-question Atlas Daily edition. It does not claim to monitor every network route or every multiplayer socket.

The public `/privacy.html` page explains the current data controls. Signed-in players can export stored account/gameplay data or request account deletion from the profile. Deletion removes sign-in identifiers and personal profile fields, clears friend connections and anonymises retained historical match records. Historical score rows may remain to preserve completed matches.

Before a broad international launch, configure a dedicated private privacy contact channel and obtain a jurisdiction-specific privacy review. Google and Discord sign-in also require valid provider credentials and callback URLs in the Render environment.

Globe Rush active rooms currently live in a process-local server map. Keep the game API on a single active instance until a shared room-state and cross-instance messaging adapter is implemented and tested. A multi-instance horizontal scale-out is not supported by the current room architecture.

## Important release notes

- Configure Render environment variables before switching the Render service to this branch.
- Configure GitHub Actions secrets before relying on the scheduled publisher.
- Configure Google/Discord OAuth before advertising those sign-in options as active.
- Add the owner email to `ADMIN_EMAILS` to enable the private admin page at `/HUMANITY/admin.html`. The page checks `/api/auth/me`, and every review action is protected again by the API.
- The first stability-point and rarity-hearts balance should be playtested before a public ranked launch.
