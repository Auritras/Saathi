# Saathi · speak your story, get hired for it

**A voice-first career copilot for students in Bharat.** Built for **HackOdisha 6.0** (Webwiz, NIT Rourkela).

A student from a tier-3 college in Odisha has usually built real things: a crop-price SMS bot, a club website, a paddy-yield model.
They still lose out because they can't write an English resume, ATS filters reject them, and nobody has given them a mock interview.
Saathi lets them **talk** in Hindi, English, Hinglish or another Indian language. It turns what they say into an evidence-backed profile,
scores it against real job descriptions, runs an interview that adjusts to their level **in their own language**, rehearses the
**group discussion (GD) round** most placement drives start with, finds teammates whose skills complement theirs, and packages
everything for the platforms recruiters already use. It installs on a phone's home screen and opens offline.

```
 🎙  Speak (Gnani Prisma STT, 10 Indian languages)
  │
  ▼
 🧠  Profile + skill graph ── PII stripped on our server ──► LLM router
  │   (+ GitHub code evidence)                               Prune ► Gnani Evon ► offline rules
  ▼
 📄  Job fit: deterministic ATS score + tailored resume + free week-by-week learning plan   (ResumeFit flow)
 🎤  Adaptive mock interview in 10 languages, optional hands-free phone-screen mode     (Adaption, Gnani)
 🗣  GD round: 3 AI candidates with their own Gnani voices; scored like a GD panel     (Gnani)
 📈  Progress over time: interview, GD, job-fit and skill charts, kept in the browser
 🤝  Complementary teammate match + Teamski channel charter          (Teamski)
 📤  Resume PDF → Livefolio / ResumeFit · proof-of-work → Fueler · Q&A dataset → Adaption
```

## Practice rounds

- **Mock placement day**: aptitude, coding, GD (optional), technical interview and HR back to back, then one report card.
- **Aptitude test**: timed quant, logical and verbal questions from a hand-checked bank. Works offline (the bank ships in the app).
- **Coding round, out loud**: explain an approach in any language; graded on method, complexity and edge cases, no code needed.
- **HR round**: the classic questions, a draft built only from your profile, and feedback on what you said and how you said it.
- **Speaking coach**: pace, filler words (English and Hindi) and length after every spoken answer.
- **Placement readiness**: a radar of six areas (aptitude, coding, GD, interview, HR, job fit) from your last 5 tries in each, one overall score, and the weakest area to practise next.
- **Interview analytics**: score trend, strongest and weakest topics, and how your pace, filler words and answer length change over time.
- **Daily question and streak**, **placement track planner** and **share cards** (a result image for WhatsApp).
- **Recruiter messages**: say what you want in any language, get a polite English email, LinkedIn note or referral request.
- **Placement cell view**: students opt in with a class code and share anonymous numbers only; a class shows nothing until 3 students join.

## Run it (about 30 seconds)

Requirements: Node.js 20 or newer. **No `npm install`: the project has zero dependencies.**

```bash
cd Saathi
cp .env.example .env      # optional: add keys; without any it runs in offline demo mode
npm start                 # http://localhost:3000
npm test                  # 13 unit tests: redaction, skills, ATS, adaptivity, languages, GD scoring, learning plan, team matching
```

With no keys at all, everything still works: browser speech (Chrome/Edge) and deterministic rule-based "AI", so a live demo can't fail
because of Wi-Fi. Add keys and the same UI switches to the real sponsor APIs. The header chips show which are `live`.

## Deploy (free, about 5 minutes)

The microphone only works on HTTPS or localhost, so phones need a hosted link. `render.yaml` sets up a free Render web service:

1. Sign in at [render.com](https://render.com) with GitHub.
2. **New + → Blueprint**, pick this repo. Render reads `render.yaml`.
3. Paste your keys when asked (`GNANI_API_KEY` and the others). Leave any you don't have empty. Keys live only in Render.
4. **Apply.** The build runs the unit tests, then the app starts at `https://saathi-xxxx.onrender.com`. Every push to `main` redeploys.

What the public settings change: the server trusts Render's proxy for visitor IPs (rate limits stay per person), sends HSTS,
caps AI calls per visitor (30/min) and for the whole site (1,500/hour) so nobody can drain your credits, and lets visitors
upload to Adaption and see the free estimate without spending your credits on a run (`ADAPTION_ALLOW_RUN=0`).

Free Render services sleep after about 15 minutes without visitors and take up to a minute to wake. Open the link a few
minutes before judging.

## How each sponsor is used

| Sponsor | What Saathi does with it | Where |
|---|---|---|
| **Gnani.ai** | Indic voice in and out. **Prisma v3** STT (`POST /stt/v3`, `indic-auto` detection) for the intro and interview answers; **Timbre v3** TTS reads questions aloud; **Evon v3.5** is an Indic-first LLM fallback. Calls are serialised because Vachana allows one active request per key. Audio is recorded as 16 kHz WAV in the browser because Prisma does not accept WebM. | `lib/gnani.js`, `public/recorder.js` |
| **Prune** | First hop of the LLM router: OpenAI-compatible gateway with caching, cheaper routing, PII blocking and a **signed receipt per response**. Receipts appear in the "AI calls" drawer in the footer. | `lib/llm.js`, footer |
| **ResumeFit** | The Job fit step uses ResumeFit's own idea: an ATS match score that never invents skills, plus tailored bullets and a gap plan. The score is deterministic (keyword coverage + project evidence), not LLM guesswork. Users then finish the resume in ResumeFit. | `lib/career.js#atsScore`, Job fit |
| **Livefolio** | One-click print of a clean one-page resume to PDF, which is exactly what Livefolio turns into a hosted portfolio site. | Share → Resume → PDF |
| **Fueler** | Every project becomes a proof-of-work card (what I built, result, stack), copied for the user's Fueler profile. | Share → Fueler |
| **Teamski** | The teammate matcher ranks people by **complementary** skill areas, then drafts a charter laid out as Teamski channels, each with a task for that channel's AI agent. Exported as Markdown. | `lib/team.js`, Team up |
| **Adaption** | (1) The interview **adapts**: score ≥ 7 means harder, ≤ 4 means easier. (2) **Send to Adaption** uploads the answers (PII redacted on the server) to Adaptive Data through its REST API, shows the free credit estimate, and runs the adaptation only when you confirm, because a run spends credits. Status and the before/after quality grade come back into the Share view. Without a key, the same rows download as JSONL. Roadmap: Odia ASR and coaching, using Adaption's 242-language data tooling, because Odia isn't among Gnani's 10 languages yet. | `lib/career.js#interviewTurn`, Share → Adaption |
| **Graphify** | The profile **skill graph** (you → skill areas → skills, with dashed arcs for skills used together in a project), fed by voice and GitHub code evidence. The repo itself is indexed with the Graphify CLI (`graphify update .`, no LLM needed): [`graphify-out/`](graphify-out) holds the interactive code graph (`graph.html`), `graph.json` and [`GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md) (394 nodes, 1,203 edges, 18 communities). We used it to review the code; it surfaced a harmless import cycle between `lib/career.js` and `lib/resources.js`. | `public/graph.js`, `lib/github.js` |
| **ArgosX** | Built for "Most Secure Build". See [SECURITY.md](SECURITY.md). Run an ArgosX scan on the deployed URL before submitting. | whole repo |

**What's real and what isn't.** Gnani and Prune are called through their documented HTTP APIs. Livefolio, Fueler,
ResumeFit and Teamski have no public developer API that we could find, so Saathi integrates through each platform's
real import path (PDF upload, copy-paste cards, Markdown, JSONL upload) instead of pretending to have an API.

## API

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/status` | | configured providers, sponsor modes |
| POST | `/api/voice/stt?lang=indic-auto` | WAV bytes (≤ 2 MB, ~30 s) | `{transcript, language}` |
| POST | `/api/voice/tts` | `{text, lang, voice?}` (any Gnani Timbre v3 voice) | audio/wav |
| POST | `/api/profile` | `{transcript}` | `{profile, redacted}` |
| GET | `/api/github/:user` | | `{skills[], repos[]}` |
| POST | `/api/jobfit` | `{profile, jd, lang?}` | `{score, matched, missing, summary, bullets, gapPlan[week, resources]}` |
| POST | `/api/interview/turn` | `{profile, history, difficulty, lang?, question?, answer?}` | `{grade, difficulty, question}` |
| GET | `/api/gd/setup` | | `{topics, personas}` |
| POST | `/api/gd/turn` | `{topic, lang, userName, transcript}` | `{turns[]}` (next 1-2 AI turns) |
| POST | `/api/gd/score` | `{topic, lang, transcript}` | `{overall, parts, metrics, verdict, strengths, improve}` |
| POST | `/api/adaption/dataset` · `/adapt` · `/status` | `{history}` / `{dataset_id}` | upload + estimate, run (spends credits), status + quality |
| POST | `/api/team/match` | `{profile, idea, consent, memberId}` | `{matches, charter}` |

## Project layout

```
server.js          HTTP server, routing, rate limits, static files
lib/security.js    headers/CSP, rate limiting, body limits, CSRF check, PII redaction
lib/llm.js         provider router: Prune → Gnani Evon → offline
lib/gnani.js       Prisma STT + Timbre TTS (serialised)
lib/career.js      profile extraction, ATS score, adaptive interview, interview languages
lib/gd.js          group discussion: AI personas, offline lines, panel-style scoring
lib/resources.js   free learning links (checked roadmap.sh pages, NPTEL, YouTube in your language)
lib/adaption.js    Adaption Adaptive Data upload, estimate, run, status
lib/team.js        complementary matching + Teamski charter
lib/github.js      public-repo skill evidence
lib/skills.js      skill dictionary (~80 skills, Hindi aliases)
public/            vanilla JS front end (no build step), SVG skill graph, WAV recorder, service worker (sw.js)
test/              node:test unit tests
```

Fonts: Bricolage Grotesque and Public Sans, self-hosted from `public/fonts/` under the SIL Open Font License (via Google Fonts).

## Demo script (2 minutes)

1. **Speak** (20 s). Tap the mic and talk in Hinglish about a project. The transcript appears (Gnani Prisma).
2. **Profile** (20 s). Hit *Build my profile*: the skill graph appears and every skill shows its evidence. Say your phone number
   in the intro and a toast shows "Removed 1 phone before calling the AI".
3. **Job fit** (25 s). Paste a real internship JD: you get a match score, the skills you have and lack, and a concrete first step for each gap.
4. **Interview** (30 s). Switch the language to Hindi and turn on hands-free: Saathi asks aloud, listens, and grades when you pause.
   A strong answer moves the difficulty bar up; a weak one moves it down.
5. **GD round** (30 s). Start a GD and cut in while Ananya is talking: she stops, and Rohan replies to your point by name. End it and
   show the panel score: share of talk, initiative, content, listening, summing up.
6. **Team up** (15 s). Get matched with a designer and a security person, not three more ML students. Teamski channels come with agent tasks.
7. **Share** (10 s). Print the resume PDF for Livefolio, copy cards for Fueler, send the interview answers to Adaption and show the credit estimate.
