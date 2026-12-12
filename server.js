// Saathi server: zero dependencies, Node >= 20.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './lib/env.js';
import {
  HttpError, securityHeaders, rateLimit, clientIp, assertSameOrigin, readBody, readJSON, str,
} from './lib/security.js';
import { gnaniConfigured, speechToText, textToSpeech, STT_LANGS, VOICES } from './lib/gnani.js';
import { llmProviders, providerHealth, probeProviders } from './lib/llm.js';
import { buildProfile, jobFit, interviewTurn } from './lib/career.js';
import { matchTeam } from './lib/team.js';
import { githubEvidence } from './lib/github.js';
import { TOPICS, publicPersonas, gdTurn, gdScore } from './lib/gd.js';
import { makeTest, gradeTest, dailyQuestion } from './lib/aptitude.js';
import { gradeCoding, hrDraft, hrReview, writeOutreach } from './lib/practice.js';
import { joinCell, leaveCell, cellReport } from './lib/cell.js';
import { adaptionConfigured, adaptionRunAllowed, uploadInterviewDataset, runAdaptation, datasetStatus } from './lib/adaption.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(ROOT, '.env'));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

// Per-visitor and whole-site limits on calls that spend AI credits.
const AI_PER_MIN = Number(process.env.AI_RATE_PER_MIN) || 30;
const AI_PER_HOUR_ALL = Number(process.env.AI_GLOBAL_PER_HOUR) || 0; // 0 = no site-wide cap

const TTS_LANGS = new Set(['auto', 'en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'pa-IN', 'ta-IN', 'te-IN']);

function sponsorStatus() {
  const llm = llmProviders().map((p) => p.name);
  // live = key set and not failing; check = key set but the provider refused it.
  const llmMode = (name) => (!llm.includes(name) ? 'demo' : providerHealth(name).ok ? 'live' : 'check');
  const note = (name) => (providerHealth(name).ok ? '' : ` (${providerHealth(name).reason})`);
  const voice = gnaniConfigured().stt;
  return [
    { sponsor: 'Gnani.ai', role: 'Indic voice in and out (Prisma STT, Timbre TTS), Evon LLM', mode: voice ? 'live' : 'demo' },
    { sponsor: 'Featherless', role: `Open-weight LLMs for profile, fit and interview${note('featherless')}`, mode: llmMode('featherless') },
    { sponsor: 'Prune', role: `LLM gateway: caching, PII block, signed receipts${note('prune')}`, mode: llmMode('prune') },
    { sponsor: 'ResumeFit', role: 'ATS-style job fit, then hand off a tailored resume', mode: 'built-in' },
    { sponsor: 'Livefolio', role: 'Resume PDF that Livefolio turns into a live portfolio', mode: 'export' },
    { sponsor: 'Fueler', role: 'Proof-of-work cards ready for your Fueler profile', mode: 'export' },
    { sponsor: 'Teamski', role: 'Teammate match + charter laid out as Teamski channels', mode: 'export' },
    { sponsor: 'Adaption', role: 'Adaptive interview, redacted answers sent to Adaptive Data', mode: adaptionConfigured() ? 'live' : 'export' },
    { sponsor: 'Graphify', role: 'Skill graph from voice + code evidence; repo indexed with Graphify', mode: 'built-in' },
    { sponsor: 'ArgosX', role: 'Hardened, dependency-free build, ready for an ArgosX scan', mode: 'built-in' },
  ];
}

// [method path] -> { handler, cost }  cost: 'cheap' | 'ai'
const routes = new Map([
  // Aptitude: a fixed, hand-checked bank, so these cost no AI credits.
  ['GET /api/aptitude/test', { cost: 'cheap', handler: async (req, url) => makeTest(url.searchParams.get('section') || 'mixed', Number(url.searchParams.get('n')) || 10) }],
  ['POST /api/aptitude/grade', { cost: 'cheap', handler: async (req) => gradeTest(await readJSON(req, 20_000)) }],
  ['GET /api/daily', { cost: 'cheap', handler: async (req, url) => dailyQuestion(url.searchParams.get('day')) }],
  ['GET /api/status', { cost: 'cheap', handler: async () => ({ llm: llmProviders().map((p) => p.name), voice: gnaniConfigured(), adaption: adaptionConfigured(), adaptionRun: adaptionConfigured() && adaptionRunAllowed(), sponsors: sponsorStatus() }) }],
  ['POST /api/voice/stt', {
    cost: 'ai',
    handler: async (req, url) => {
      if (!gnaniConfigured().stt) throw new HttpError(503, 'Server voice is not configured');
      const wav = await readBody(req, 2_000_000);
      if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
        throw new HttpError(415, 'Send a WAV recording');
      }
      const lang = url.searchParams.get('lang');
      return speechToText(wav, STT_LANGS.has(lang) ? lang : 'indic-auto');
    },
  }],
  ['POST /api/voice/tts', {
    cost: 'ai',
    handler: async (req) => {
      if (!gnaniConfigured().tts) throw new HttpError(503, 'Server voice is not configured');
      const body = await readJSON(req, 8_000);
      const text = str(body.text, 2000);
      if (!text) throw new HttpError(400, 'Nothing to say');
      const lang = TTS_LANGS.has(body.lang) ? body.lang : 'en-IN';
      const { audio, type } = await textToSpeech(text, lang, VOICES.has(body.voice) ? body.voice : '');
      return { binary: audio, type };
    },
  }],
  ['POST /api/profile', { cost: 'ai', handler: async (req) => buildProfile((await readJSON(req)).transcript) }],
  ['POST /api/jobfit', { cost: 'ai', handler: async (req) => { const b = await readJSON(req); return jobFit(b.profile, b.jd, b.lang); } }],
  ['POST /api/interview/turn', { cost: 'ai', handler: async (req) => interviewTurn(await readJSON(req, 96_000)) }],
  ['POST /api/adaption/dataset', { cost: 'ai', handler: async (req) => uploadInterviewDataset((await readJSON(req, 96_000)).history) }],
  ['POST /api/adaption/adapt', { cost: 'ai', handler: async (req) => runAdaptation((await readJSON(req)).dataset_id) }],
  ['POST /api/adaption/status', { cost: 'cheap', handler: async (req) => datasetStatus((await readJSON(req)).dataset_id) }],
  ['GET /api/gd/setup', { cost: 'cheap', handler: async () => ({ topics: TOPICS, personas: publicPersonas() }) }],
  ['POST /api/gd/turn', { cost: 'ai', handler: async (req) => gdTurn(await readJSON(req, 96_000)) }],
  ['POST /api/gd/score', { cost: 'ai', handler: async (req) => gdScore(await readJSON(req, 96_000)) }],
  ['POST /api/coding/grade', { cost: 'ai', handler: async (req) => gradeCoding(await readJSON(req, 20_000)) }],
  ['POST /api/hr/draft', { cost: 'ai', handler: async (req) => hrDraft(await readJSON(req, 40_000)) }],
  ['POST /api/hr/review', { cost: 'ai', handler: async (req) => hrReview(await readJSON(req, 20_000)) }],
  ['POST /api/outreach', { cost: 'ai', handler: async (req) => writeOutreach(await readJSON(req, 40_000)) }],
  // Placement cell: anonymous numbers only, opt-in. Not AI, so 'cheap'.
  ['POST /api/cell/join', { cost: 'cheap', handler: async (req) => joinCell(await readJSON(req, 4_000)) }],
  ['POST /api/cell/leave', { cost: 'cheap', handler: async (req) => leaveCell(await readJSON(req, 1_000)) }],
  ['GET /api/cell', { cost: 'cheap', handler: async (req, url) => cellReport(url.searchParams.get('code')) }],
  ['POST /api/team/match', { cost: 'ai', handler: async (req) => matchTeam(await readJSON(req)) }],
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function sendJSON(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  let p;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    throw new HttpError(400, 'Bad path');
  }
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC + path.sep) || p.includes('\0')) throw new HttpError(404, 'Not found');
  let data;
  try {
    data = await readFile(file);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  const ip = clientIp(req);
  try {
    if (!url.pathname.startsWith('/api/')) return await serveStatic(req, res, url);

    if (!rateLimit(`all:${ip}`, 120)) throw new HttpError(429, 'Too many requests, slow down a little');
    if (req.method === 'GET' && url.pathname.startsWith('/api/github/')) {
      if (!rateLimit(`gh:${ip}`, 10)) throw new HttpError(429, 'Too many GitHub lookups, wait a minute');
      return sendJSON(res, 200, await githubEvidence(url.pathname.slice('/api/github/'.length)));
    }
    const route = routes.get(`${req.method} ${url.pathname}`);
    if (!route) throw new HttpError(404, 'Not found');
    if (req.method === 'POST') assertSameOrigin(req);
    if (route.cost === 'ai') {
      if (!rateLimit(`ai:${ip}`, AI_PER_MIN)) throw new HttpError(429, 'Too many AI requests, wait a minute');
      if (AI_PER_HOUR_ALL && !rateLimit('ai:all', AI_PER_HOUR_ALL, 3_600_000)) throw new HttpError(429, 'Saathi is very busy right now. Please try again in a little while.');
    }

    const out = await route.handler(req, url);
    if (out?.binary) {
      res.writeHead(200, { 'Content-Type': out.type, 'Cache-Control': 'no-store' });
      return res.end(out.binary);
    }
    if (out?.error) return sendJSON(res, 400, out);
    sendJSON(res, 200, out);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error('[server]', e);
    if (!res.headersSent) sendJSON(res, status, { error: status === 500 ? 'Something went wrong' : e.message });
    else res.end();
  }
});

server.requestTimeout = 60_000;
server.headersTimeout = 15_000;
server.listen(PORT, HOST, () => {
  const llm = llmProviders().map((p) => p.name);
  console.log(`Saathi running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`  LLM providers: ${llm.length ? llm.join(' -> ') + ' -> offline' : 'offline demo mode (no keys)'}`);
  console.log(`  Voice: ${gnaniConfigured().stt ? 'Gnani Vachana' : 'browser speech (no GNANI_API_KEY)'}`);
  console.log(`  Adaption: ${adaptionConfigured() ? 'Adaptive Data API' : 'JSONL download only (no ADAPTION_API_KEY)'}`);
  if (process.env.NODE_ENV !== 'test') {
    probeProviders();
    // Re-check before a parked provider's 10 minutes run out, so no student request pays for a known failure.
    setInterval(probeProviders, 9 * 60_000).unref();
  }
});
