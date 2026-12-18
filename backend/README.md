# AadilClips AI Studio — Backend + Admin Panel

Real backend for the audience site: public content API, tracking/stats, optional leads, and a secure admin panel (black-red, mobile responsive).

## Run locally
```bash
cd ~/workspace/aadilclips-backend
npm install
ADMIN_EMAIL=admin@test.local ADMIN_PASSWORD=test-password-123 PORT=3100 npm start
# open http://127.0.0.1:3100/admin
npm test   # with server running on 3100 and same env
```
Local dev fallback password is `admin123` only when `NODE_ENV` is not production and no admin password env is set. Never use that in production.

## Deploy on Render
1. Push this folder to a GitHub repo (or connect repo in Render).
2. Render → New → Blueprint / Web Service using `render.yaml`, or manually:
   - Build: `npm install`
   - Start: `npm start`
   - Health check: `/health`
3. Create Render Postgres and set `DATABASE_URL` for persistent stats/content/leads.
   Without `DATABASE_URL`, local JSON fallback is used and **can reset on redeploy/restart** on ephemeral disk.
4. Set env vars (below), deploy, open `https://YOUR-BACKEND.onrender.com/admin`.

## Env vars
| Var | Required | Notes |
|---|---|---|
| `ADMIN_EMAIL` | yes | Admin login email |
| `ADMIN_PASSWORD_HASH` | preferred | `node scripts/hash-password.js "password"` → `scrypt:salt:hash` |
| `ADMIN_PASSWORD` | alternative | Plain env password if hash not set |
| `SESSION_SECRET` | yes prod | Long random secret for signed session cookie |
| `ALLOWED_ORIGINS` | yes | e.g. `https://muse.ai` (comma-separated). `*` allows any origin for public API |
| `DATABASE_URL` | prod | Render Postgres URL. Without it JSON fallback + warning |
| `PORT` | Render sets | Default 3000 |
| `DATA_DIR` | optional | JSON fallback directory |

## API
- `GET /health`
- `GET /api/public/content` — headline, subheadline, announcement, Instagram, Muse code/link, FAQ, campaign presets/hashtags
- `POST /api/track` `{type, anonId, path, meta}` — types: `page_view`, `tool_use`, `caption_generation`, `clip_export`, `lead_submit`, `cta_click`, `custom`
- `POST /api/leads` `{name?, email?, anonId}` — optional audience name/email
- `POST /api/admin/login` `{email,password}` → HttpOnly session cookie + CSRF token
- `GET /api/admin/me`, `POST /api/admin/logout`
- `GET /api/admin/stats`, `GET /api/admin/leads`
- `GET /api/admin/content`, `PUT /api/admin/content` (CSRF header `X-CSRF-Token`)

Audience integration: see `client-snippet.js`. Set `AADIL_API` to deployed backend, call `aadilTrack('page_view')`, `caption_generation`, `clip_export`, and load `aadilContent()` to render headline/FAQ/campaigns.

## Security
- Timing-safe password check, scrypt hash support, signed HttpOnly SameSite=Lax cookie (Secure in production), CSRF on admin mutations, basic rate limits (login/track/leads), security headers, body size limit, CORS allowlist.
- Unique visitors are approximate via anonymous browser id (`anonId` in localStorage), not fingerprinting.

## Limitations
- Not deployed by this build; Render/GitHub login + env vars needed.
- JSON fallback is not persistent on Render ephemeral disk — use Postgres.
- Stats only count events the audience site actually sends via `/api/track`; existing Muse static site must add `client-snippet.js` calls.
- No user accounts/passwords for audience; leads are optional name/email only.
- Admin content updates affect sites reading `/api/public/content`; hard-coded static text won't change until integrated.
