# Security design (ArgosX "Most Secure Build")

Saathi handles students' personal stories, so it is built to collect little and expose less.

## Supply chain
- **Zero npm dependencies.** `package.json` has no `dependencies`, so there is no `node_modules` to compromise and nothing for `npm audit` to flag.
- No CDN scripts, fonts or analytics. Every byte the browser runs is served from this repo.

## Browser hardening (`lib/security.js`)
- Strict **CSP**: `default-src 'self'`, no inline scripts or styles, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP and CORP `same-origin`.
- `Permissions-Policy` allows the microphone for this origin only; camera, geolocation and payment are off.
- HSTS when `HTTPS=1`.
- **No `innerHTML` with user or AI data.** All DOM is built with `textContent`, and SVG labels use `textContent` too, so model output can't inject markup.

## API hardening (`server.js`)
- **CSRF:** POSTs with a foreign `Origin` header are rejected, and JSON endpoints require `Content-Type: application/json`.
- **Rate limits per IP:** 120 requests/min overall, 30/min for AI and voice, 10/min for GitHub lookups.
- **Body limits:** 64 KB JSON (96 KB for interview history) and 2 MB audio. Audio must start with a valid `RIFF…WAVE` header.
- **Server timeouts:** 15 s for headers, 60 s per request, 30 s on every upstream call.
- **Path traversal:** static paths are normalised and must stay inside `public/`.
- Every input is type-checked and length-clamped (`str`, `clampInt`, `arr`). LLM output is re-sanitised with the same functions before it reaches the client.
- Errors: clients get generic messages. Upstream provider errors and stack traces are logged on the server only.
- GitHub usernames are validated against GitHub's own username rules before any outbound request, so there's no SSRF.
- The server binds to `127.0.0.1` by default. Set `HOST=0.0.0.0` deliberately when deploying.

## Privacy
- **PII redaction before any LLM call:** emails, Indian mobile numbers, Aadhaar and PAN become `[EMAIL]`, `[PHONE]`, `[AADHAAR]` and `[PAN]` on our server. Prune's gateway adds a second PII block, and each call returns a signed receipt.
- Profiles live in the user's browser (`localStorage`). The server stores no profiles, and *Forget everything* wipes the browser copy.
- The teammate pool is **opt-in**. It keeps first name, skills and idea only, auto-expires after 6 hours, and is capped at 500 entries.
- The exported Adaption dataset is redacted on the client before download.
- API keys stay in `.env` (git-ignored) and are only ever sent to their own provider.

## Before submitting
1. Deploy behind HTTPS and set `HTTPS=1`.
2. Run an ArgosX scan on the deployed URL (https://getargosx.com) and fix anything it reports.
3. Run `npm test`.
