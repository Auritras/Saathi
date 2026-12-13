import { startRecording } from './recorder.js';
import { renderSkillGraph } from './graph.js';
import { makeTest, gradeTest, dailyQuestion } from './aptitude-bank.js';
import { CODING, HR, OUTREACH } from './practice-bank.js';
import { readiness, interviewStats } from './readiness.js';
import { speechStats, dayKey, streakOf, bestStreak, lastWeek, TRACKS, daysUntil } from './coach.js';

// ---------------------------------------------------------------- helpers --
const $ = (s) => document.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const toast = (msg) => {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3200);
};
const download = (name, text, type = 'text/plain') => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Numbers count up and the ring sweeps, so a result reads as an arrival, not a swap.
function countUp(node, to, fmt = String, ms = 900) {
  if (reduced() || ms <= 0) { node.textContent = fmt(to); return; }
  const dec = Number.isInteger(to) ? 0 : 1;
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms)); // rAF time can trail t0 slightly
    const v = k === 1 ? to : Math.round(to * (1 - 2 ** (-10 * k)) * 10 ** dec) / 10 ** dec;
    node.textContent = fmt(v);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function setScore(el, value, pct, fmt = String) {
  el.className = `score ${pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'low'}`;
  if (reduced()) { el.style.setProperty('--p', pct); el.querySelector('span').textContent = fmt(value); return; }
  el.style.setProperty('--p', 0);
  void el.offsetWidth;
  requestAnimationFrame(() => el.style.setProperty('--p', pct));
  countUp(el.querySelector('span'), value, fmt);
}
const busy = async (btn, fn) => {
  const kids = [...btn.childNodes];
  btn.disabled = true;
  btn.textContent = 'Working…';
  try { return await fn(); } finally { btn.disabled = false; btn.replaceChildren(...kids); }
};

// ------------------------------------------------------------------ state --
const KEY = 'saathi.v1';
const fresh = () => ({
  transcript: '', lang: 'indic-auto', profile: null, github: null, jd: '', fit: null,
  interview: { history: [], difficulty: 2, current: null }, idea: '', team: null,
  memberId: crypto.randomUUID(), calls: [], adaption: null,
  handsFree: false, gd: null, plan: {},
  daily: {}, track: null, apt: null,
  coding: { id: '' }, hr: { id: 'about', drafts: {} }, mock: null, cell: null, cellMember: crypto.randomUUID(),
  // Progress over time: kept when an interview restarts.
  progress: { scores: [], fits: [], skills: [], gds: [], apt: [], coding: [], hr: [], mock: [] },
});
let state = (() => {
  try {
    const s = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) };
    s.progress = { ...fresh().progress, ...s.progress };
    return s;
  } catch { return fresh(); }
})();
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); renderNav(currentView); if (state.cell) syncCellSoon(); };
let status = { voice: { stt: false, tts: false }, llm: [], sponsors: [] };

async function api(path, body, label) {
  let r;
  try {
    r = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(navigator.onLine ? 'Could not reach Saathi. Check your connection and try again.' : 'You are offline. Your saved profile, plan and progress still work; AI features need a connection.');
  }
  const j = await r.json().catch(() => ({ error: 'Unexpected response from server' }));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  if (j.provider) {
    state.calls.unshift({ at: new Date().toLocaleTimeString(), what: label, provider: j.provider, model: j.model, receipt: j.receipt ? JSON.stringify(j.receipt).slice(0, 160) : '' });
    state.calls = state.calls.slice(0, 15);
    renderCalls();
    refreshStatus();
  }
  return j;
}

// Profile with GitHub evidence merged in (never mutates the saved profile).
function fullProfile() {
  if (!state.profile) return null;
  const p = structuredClone(state.profile);
  for (const g of state.github?.skills || []) {
    const ev = `GitHub: ${g.repos.slice(0, 3).join(', ')}${g.repos.length > 3 ? '…' : ''}`;
    const s = p.skills.find((x) => x.name.toLowerCase() === g.name.toLowerCase());
    if (s) { s.level = Math.min(5, s.level + 1); s.evidence = [s.evidence, ev].filter(Boolean).join(' · '); }
    else p.skills.push({ name: g.name, category: g.category, level: Math.min(4, 1 + g.repos.length), evidence: ev });
  }
  return p;
}

// ------------------------------------------------------------- navigation --
function renderNav(view) {
  const done = {
    speak: Boolean(state.profile),
    profile: Boolean(state.profile),
    fit: Boolean(state.fit),
    interview: state.interview.history.length > 0,
    gd: Boolean(state.gd?.score),
    aptitude: state.progress.apt.length > 0,
    coding: state.progress.coding.length > 0,
    hr: state.progress.hr.length > 0,
    mock: state.progress.mock.length > 0,
    home: false,
    team: Boolean(state.team),
    export: false,
  };
  document.querySelectorAll('.route button').forEach((b) => {
    const active = b.dataset.view === view;
    b.classList.toggle('active', active);
    b.classList.toggle('done', done[b.dataset.view] && !active);
    if (active) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
}
let currentView = 'home';
const leaveHooks = [];
function show(view) {
  if (view !== currentView) leaveHooks.forEach((f) => f(view));
  const swap = () => {
    currentView = view;
    renderNav(view);
    document.querySelectorAll('.view').forEach((s) => (s.hidden = s.id !== `view-${view}`));
    if (view === 'profile') renderProfile();
    if (view === 'home') renderHome();
    if (view === 'mock') renderMock();
  };
  // Cross-fade between views where the browser supports it; plain swap elsewhere.
  if (document.startViewTransition && !reduced() && document.visibilityState === 'visible') document.startViewTransition(swap);
  else swap();
  window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  document.querySelector(`.route button[data-view="${view}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
document.querySelectorAll('.route button, [data-goto]').forEach((b) =>
  b.addEventListener('click', () => show(b.dataset.view || b.dataset.goto)));

// Live waveform on the Speak stage.
const BARS = 40;
const wave = $('#wave');
wave.replaceChildren(...Array.from({ length: BARS }, () => h('i')));
const levels = new Array(BARS).fill(0);
function pushLevel(v) {
  levels.shift();
  levels.push(v);
  wave.querySelectorAll('i').forEach((bar, i) => {
    const centre = 1 - Math.abs(i - BARS / 2) / (BARS / 2);
    bar.style.height = `${Math.max(8, Math.min(100, levels[i] * 100 * (0.55 + centre * 0.6)))}%`;
  });
}
function waveMode(mode) {
  wave.classList.toggle('live', mode === 'live');
  wave.classList.toggle('sim', mode === 'sim');
  if (mode === 'sim') wave.querySelectorAll('i').forEach((bar, i) => { bar.style.height = ''; bar.style.animationDelay = `${(i % 7) * -0.16}s`; });
  if (!mode) { levels.fill(0); pushLevel(0); }
}

// ------------------------------------------------------------------ voice --
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const srLang = (l) => (!l || l === 'indic-auto' ? 'en-IN' : l);
const saveData = () => Boolean(navigator.connection?.saveData);

// Starts one listening session. Returns { stop, done } where done resolves to
// the transcript ('' if nothing was heard). Gnani Prisma when the server has a
// key, the browser's speech engine otherwise.
async function startListening({ lang = 'indic-auto', maxSeconds = 30, silenceMs = 0, onLevel, label = 'speech → text' } = {}) {
  if (status.voice.stt) {
    let resolveWav;
    const wavP = new Promise((r) => { resolveWav = r; });
    const t = { start: 0, end: 0, auto: false };
    const r = await startRecording({ maxSeconds, silenceMs, onLevel, onAutoStop: (p) => { t.end ||= Date.now(); t.auto = true; resolveWav(p); } });
    t.start = Date.now();
    const done = wavP.then(async (wav) => {
      const res = await fetch(`/api/voice/stt?lang=${encodeURIComponent(lang)}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not transcribe');
      state.calls.unshift({ at: new Date().toLocaleTimeString(), what: label, provider: j.provider, model: j.model, receipt: '' });
      renderCalls();
      return (j.transcript || '').trim();
    });
    return { stop: () => { t.end ||= Date.now(); resolveWav(r.stop()); }, done, engine: 'gnani', seconds: () => spoke(t, silenceMs) };
  }
  if (!SR) throw Object.assign(new Error('Voice needs Chrome/Edge or a Gnani key on the server. You can type instead.'), { name: 'NoVoice' });
  const sr = new SR();
  sr.lang = srLang(lang);
  sr.continuous = !silenceMs; // hands-free: let the engine end on a pause
  sr.interimResults = false;
  const parts = [];
  const t = { start: Date.now(), end: 0, auto: Boolean(silenceMs) };
  const done = new Promise((resolve, reject) => {
    sr.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) parts.push(e.results[i][0].transcript); };
    sr.onend = () => { t.end ||= Date.now(); clearTimeout(cap); resolve(parts.join(' ').trim()); };
    sr.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') reject(new Error(`Mic: ${e.error}`)); };
  });
  const cap = setTimeout(() => sr.stop(), maxSeconds * 1000);
  sr.start();
  return { stop: () => { t.end ||= Date.now(); sr.stop(); }, done, engine: 'browser', seconds: () => spoke(t, silenceMs) };
}
// Seconds of speech: recording time minus the silence that ended it.
const spoke = (t, silenceMs) => Math.max(0, ((t.end || Date.now()) - t.start) / 1000 - (t.auto && silenceMs ? silenceMs / 1000 : 0));

const micError = (e) => (e.name === 'NotAllowedError' ? 'Microphone permission was denied' : e.name === 'NoVoice' ? e.message : e.message || 'Could not start the microphone');

// Toggles recording on `button`; appends recognised text to `textarea`.
function wireMic(button, textarea, getLang = () => state.lang) {
  let session = null;
  const label = button.querySelector('.mic-label');
  const idle = label.textContent;
  const isStage = button.id === 'mic';
  // Seconds of voice behind the text in this box, for the speaking coach.
  textarea.voiceSecs = 0;
  textarea.addEventListener('input', () => { if (!textarea.value.trim()) textarea.voiceSecs = 0; });
  const setOn = (on) => {
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
    label.textContent = on ? 'Listening… tap to stop' : idle;
    if (!on && isStage) waveMode(null);
  };
  button.addEventListener('click', async () => {
    if (session) { label.textContent = 'Transcribing…'; return session.stop(); }
    try {
      session = await startListening({ lang: getLang(), maxSeconds: 55, onLevel: isStage ? pushLevel : null });
      setOn(true);
      if (isStage) waveMode(session.engine === 'gnani' ? 'live' : 'sim');
      const p = session.done;
      const sess = session;
      p.finally(() => { setOn(false); session = null; }).catch(() => {});
      const text = await p;
      if (text) {
        textarea.voiceSecs = (textarea.voiceSecs || 0) + sess.seconds();
        textarea.value = (textarea.value ? textarea.value.trimEnd() + ' ' : '') + text;
        textarea.dispatchEvent(new Event('input'));
      }
    } catch (e) {
      setOn(false);
      session = null;
      toast(micError(e));
    }
  });
}

// Speech out. Clips are cached so replays and prefetched lines start at once.
const clipCache = new Map(); // key -> Promise<objectURL|null>
const clipKey = (text, lang, voice) => `${voice || ''}|${lang}|${text}`;
function fetchClip(text, lang = 'en-IN', voice = '') {
  if (!status.voice.tts || !text) return Promise.resolve(null);
  const k = clipKey(text, lang, voice);
  if (!clipCache.has(k)) {
    const p = fetch('/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang, voice: voice || undefined }) })
      .then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : null))
      .catch(() => null);
    clipCache.set(k, p);
    if (clipCache.size > 40) clipCache.delete(clipCache.keys().next().value);
  }
  return clipCache.get(k);
}
const prefetchSpeech = (text, lang, voice) => { if (!saveData()) fetchClip(text, lang, voice); };

let audio;
let speakToken = 0;
function stopSpeaking() {
  speakToken++;
  audio?.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
// Resolves when the line has finished playing (or was interrupted).
async function speak(text, lang = 'en-IN', { voice = '', browserPitch = 1, browserOnly = false } = {}) {
  if (!text) return;
  stopSpeaking();
  const mine = speakToken;
  const url = browserOnly ? null : await fetchClip(text, lang, voice);
  if (mine !== speakToken) return;
  if (url) {
    audio = new Audio(url);
    return new Promise((resolve) => {
      audio.onended = audio.onerror = audio.onpause = () => resolve();
      audio.play().catch(() => resolve());
    });
  }
  if (!('speechSynthesis' in window)) return;
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = srLang(lang);
    u.pitch = browserPitch;
    // Some engines never fire onend; don't let a GD or hands-free loop hang on it.
    const cap = setTimeout(resolve, 2500 + text.split(/\s+/).length * 500);
    u.onend = u.onerror = () => { clearTimeout(cap); resolve(); };
    speechSynthesis.speak(u);
  });
}

// ------------------------------------------------------------------ speak --
const SAMPLE = `Namaste, my name is Subhashree Mohanty. I am a third year B.Tech student in computer science at a college in Bhubaneswar.
Last semester I built a crop price alert app for farmers in Cuttack using Python, Flask and React. It sends SMS alerts and around 300 farmers used it during the kharif season.
I also did a machine learning project with pandas and scikit to predict paddy yield, and I lead the coding club, where I teach Git and data structures to juniors.
I am good at public speaking. I want to become an ML engineer and I am looking for an internship where I can work on AI for Indian languages.`;

function initSpeak() {
  const ta = $('#transcript');
  ta.value = state.transcript;
  ta.addEventListener('input', () => { state.transcript = ta.value; save(); });
  $('#lang').value = state.lang;
  $('#lang').addEventListener('change', (e) => { state.lang = e.target.value; save(); });
  $('#sample').addEventListener('click', () => { ta.value = SAMPLE; ta.dispatchEvent(new Event('input')); });
  wireMic($('#mic'), ta);

  $('#build').addEventListener('click', (e) => busy(e.currentTarget, buildProfile));

  $('#gh').value = state.github?.user || '';
  $('#gh-go').addEventListener('click', (e) => busy(e.target, async () => {
    const u = $('#gh').value.trim();
    if (!u) return toast('Enter a GitHub username');
    try {
      state.github = await api(`/api/github/${encodeURIComponent(u)}`);
      save();
      renderGithubNote();
      if (state.profile) toast('Code evidence added to your profile');
    } catch (err) { toast(err.message); }
  }));
  renderGithubNote();
}
async function buildProfile() {
  try {
    const r = await api('/api/profile', { transcript: $('#transcript').value }, 'build profile');
    state.profile = r.profile;
    state.progress.skills.push({ at: Date.now(), count: fullProfile().skills.length });
    state.progress.skills = state.progress.skills.slice(-100);
    save();
    const red = Object.entries(r.redacted || {}).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ');
    if (red) toast(`Removed ${red} before calling the AI`);
    show('profile');
  } catch (err) { toast(err.message); }
}
function renderGithubNote() {
  const g = state.github;
  $('#gh-out').textContent = g ? `${g.repoCount} public repos read · ${g.skills.map((s) => s.name).slice(0, 8).join(', ') || 'no recognised skills yet'}` : '';
}

// ---------------------------------------------------------------- profile --
function renderProfile() {
  const p = fullProfile();
  $('#profile-empty').hidden = Boolean(p);
  $('#profile-body').hidden = !p;
  if (!p) return;
  $('#p-name').textContent = p.name || 'Your profile';
  $('#p-headline').textContent = p.headline;
  $('#p-summary').textContent = p.summary;
  $('#p-edu').textContent = p.education || '—';
  $('#p-goal').textContent = p.goals || '—';
  renderSkillGraph($('#graph'), p);
  const cats = [...new Set(p.skills.map((s) => s.category))];
  $('#legend').replaceChildren(...cats.map((c) => h('li', {}, h('i', { class: `sw sw-${slug(c)}` }), c)));
  $('#p-skills').replaceChildren(...[...p.skills].sort((a, b) => b.level - a.level).map((s) =>
    h('li', {},
      h('div', { class: 'skill-top' }, h('b', {}, s.name), h('span', { class: 'lvl', 'aria-label': `level ${s.level} of 5` }, ...[1, 2, 3, 4, 5].map((i) => h('i', { class: i <= s.level ? 'on' : '' })))),
      s.evidence ? h('small', {}, s.evidence) : null)));
  $('#p-projects').replaceChildren(...(p.projects.length ? p.projects : []).map((x) =>
    h('li', {}, h('b', {}, x.title), h('p', {}, x.description), x.impact ? h('p', { class: 'impact' }, x.impact) : null,
      h('div', { class: 'chips' }, x.skills.map((s) => h('span', { class: 'chip' }, s))))));
  if (!p.projects.length) $('#p-projects').append(h('li', { class: 'muted' }, 'No projects yet. Tell Saathi about something you built.'));
  const last = state.calls.find((c) => c.what === 'build profile');
  $('#p-meta').textContent = last ? `Built by ${last.provider} (${last.model})` : '';
  renderProgress();
}
const slug = (c) => c.toLowerCase().replace(/[^a-z]+/g, '-');

// ------------------------------------------------------------- progress --
const SVGNS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  kids.forEach((k) => el.append(k));
  return el;
};
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

// One series per chart, so no legend; each chart keeps its own scale (no shared axis).
function miniChart(points, max, fmt, noun) {
  const W = 280, H = 96, L = 26, R = 14, T = 10, B = 16;
  const x = (i) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'mini', role: 'img', 'aria-label': `${noun}: ${points.map((p) => fmt(p.v)).join(', ')}` });
  for (const v of [0, max]) {
    svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), s('text', { x: L - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' }, fmt(v)));
  }
  if (points.length > 1) svg.append(s('polyline', { points: points.map((p, i) => `${x(i)},${y(p.v)}`).join(' '), class: 'line' }));
  points.forEach((p, i) => {
    const g = s('g', { class: 'pt' }, s('title', {}, `${noun} ${i + 1}: ${fmt(p.v)} · ${day(p.at)}`),
      s('circle', { cx: x(i), cy: y(p.v), r: 11, class: 'hit' }), s('circle', { cx: x(i), cy: y(p.v), r: 4, class: 'dot' }));
    svg.append(g);
  });
  const last = points.at(-1);
  svg.append(s('text', { x: Math.min(x(points.length - 1), W - R), y: Math.max(y(last.v) - 9, 9), class: 'end', 'text-anchor': points.length === 1 ? 'middle' : 'end' }, fmt(last.v)));
  return svg;
}

function renderProgress() {
  const pr = state.progress;
  // Profiles built before progress tracking existed start their line today.
  if (state.profile && !pr.skills.length) { pr.skills.push({ at: Date.now(), count: fullProfile().skills.length }); save(); }
  const tile = (title, list, max, fmt, noun, empty, goto) => {
    const pts = list.slice(-30).map((p) => ({ at: p.at, v: p.v }));
    if (!pts.length) {
      return h('div', { class: 'tile empty-tile' }, h('p', { class: 'tile-k' }, title), h('p', { class: 'muted' }, empty),
        goto ? h('button', { class: 'btn small', 'data-goto': goto, onclick: () => show(goto) }, 'Try it') : null);
    }
    const first = pts[0].v, last = pts.at(-1).v;
    const d = Math.round((last - first) * 10) / 10;
    return h('div', { class: 'tile' },
      h('p', { class: 'tile-k' }, title),
      h('p', { class: 'tile-v' }, fmt(last), h('small', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, pts.length > 1 ? `${d > 0 ? '+' : ''}${fmt(d)} since first` : 'first one')),
      miniChart(pts, max, fmt, noun));
  };
  const avg5 = pr.scores.map((p, i, a) => ({ at: p.at, v: Math.round((a.slice(Math.max(0, i - 4), i + 1).reduce((n, q) => n + q.score, 0) / Math.min(5, i + 1)) * 10) / 10 }));
  $('#progress').replaceChildren(
    tile('Interview score (average of last 5)', avg5, 10, (v) => String(v), 'Answer', 'Answer a few interview questions to start your line.', 'interview'),
    tile('GD score', pr.gds.map((p) => ({ at: p.at, v: p.score })), 10, (v) => String(v), 'GD', 'Your first group discussion will show here.', 'gd'),
    tile('Aptitude test', pr.apt.map((p) => ({ at: p.at, v: p.score })), 100, (v) => `${v}%`, 'Test', 'Take a timed aptitude test to start your line.', 'aptitude'),
    tile('Coding round', pr.coding.map((p) => ({ at: p.at, v: p.score })), 10, (v) => String(v), 'Problem', 'Explain a coding problem out loud to start your line.', 'coding'),
    tile('HR round', pr.hr.map((p) => ({ at: p.at, v: p.score })), 10, (v) => String(v), 'Answer', 'Rehearse an HR question to start your line.', 'hr'),
    tile('Job fit', pr.fits.map((p) => ({ at: p.at, v: p.score })), 100, (v) => `${v}%`, 'Job check', 'Check your fit for a job to track it.', 'fit'),
    tile('Skills with evidence', pr.skills.map((p) => ({ at: p.at, v: p.count })), Math.max(10, ...pr.skills.map((p) => p.count)), (v) => String(v), 'Profile update', 'Rebuild your profile after you learn something new.', null),
  );
  const rows = [
    ...pr.scores.map((p) => [p.at, 'Interview answer', `${p.score}/10 at level ${p.difficulty}`]),
    ...pr.gds.map((p) => [p.at, 'Group discussion', `${p.score}/10`]),
    ...pr.apt.map((p) => [p.at, 'Aptitude test', `${p.score}%`]),
    ...pr.coding.map((p) => [p.at, `Coding: ${p.title || ''}`, `${p.score}/10`]),
    ...pr.hr.map((p) => [p.at, 'HR answer', `${p.score}/10`]),
    ...pr.mock.map((p) => [p.at, 'Mock placement day', `${p.score}% overall`]),
    ...pr.fits.map((p) => [p.at, `Job fit${p.role ? `: ${p.role}` : ''}`, `${p.score}%`]),
    ...pr.skills.map((p) => [p.at, 'Profile', `${p.count} skills`]),
  ].sort((a, b) => b[0] - a[0]).slice(0, 60);
  $('#progress-rows').replaceChildren(...rows.map(([at, what, v]) => h('tr', {}, h('td', {}, `${day(at)} ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`), h('td', {}, what), h('td', {}, v))));
}

// Legend swatch colours are static classes in app.css (CSP blocks inline styles).

$('#p-listen').addEventListener('click', () => {
  const p = fullProfile();
  if (p) speak(`${p.name ? p.name + '. ' : ''}${p.headline}. ${p.summary}`);
});

// -------------------------------------------------------------------- fit --
const SAMPLE_JD = `AI/ML Intern, Bhubaneswar (hybrid). You will build data pipelines in Python with pandas and NumPy,
train and evaluate machine learning models in PyTorch, and ship them behind REST APIs with FastAPI and Docker.
Nice to have: NLP for Indian languages, SQL, Git, and clear communication with non-technical teams.`;

function initFit() {
  $('#jd').value = state.jd;
  $('#jd').addEventListener('input', (e) => { state.jd = e.target.value; save(); });
  $('#fit-sample').addEventListener('click', () => { $('#jd').value = SAMPLE_JD; state.jd = SAMPLE_JD; save(); });
  $('#fit-go').addEventListener('click', (e) => busy(e.target, async () => {
    if (!state.profile) return toast('Build your profile first');
    try {
      state.fit = await api('/api/jobfit', { profile: fullProfile(), jd: $('#jd').value, lang: ivLang() }, 'job fit');
      state.fit.role = jobTitle($('#jd').value);
      state.progress.fits.push({ at: Date.now(), score: state.fit.score, role: state.fit.role });
      state.progress.fits = state.progress.fits.slice(-100);
      save();
      renderFit();
    } catch (err) { toast(err.message); }
  }));
  $('#fit-print').addEventListener('click', () => printResume(true));
  $('#fit-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(resumeMarkdown()); toast('Tailored resume copied: paste it into ResumeFit'); }
    catch { toast('Copy was blocked by the browser'); }
  });
  $('#fit-gaps').addEventListener('change', (e) => {
    if (!e.target.matches('input[type=checkbox]')) return;
    state.plan[e.target.value] = e.target.checked;
    save();
    renderPlanProgress();
  });
  renderFit();
}
// First line of a JD, trimmed, usually names the role.
const jobTitle = (jd) => (String(jd).trim().split(/\n|\.\s/)[0] || '').split(/[,(|–-]\s/)[0].slice(0, 70).trim();
const planKey = (g) => `${state.fit?.role || ''}|${g.skill}`;
function renderPlanProgress() {
  const gaps = state.fit?.gapPlan || [];
  const done = gaps.filter((g) => state.plan[planKey(g)]).length;
  $('#plan-progress').textContent = gaps.length ? `${done} of ${gaps.length} weeks done` : '';
}
function renderFit() {
  const f = state.fit;
  $('#fit-out').hidden = !f;
  if (!f) return;
  setScore($('#fit-score'), f.score, f.score, (v) => `${v}%`);
  $('#fit-verdict').textContent = f.verdict;
  const chips = (list, cls) => (list.length ? list.map((s) => h('span', { class: `chip ${cls}` }, s)) : [h('span', { class: 'muted' }, 'none')]);
  $('#fit-matched').replaceChildren(...chips(f.matched, 'ok'));
  $('#fit-missing').replaceChildren(...chips(f.missing, 'miss'));
  $('#fit-bullets').replaceChildren(...f.bullets.map((b) => h('li', {}, b)));
  $('#fit-gaps').replaceChildren(...f.gapPlan.map((g, i) => {
    const id = `plan-${i}`;
    return h('li', {},
      h('div', { class: 'plan-top' },
        h('input', { type: 'checkbox', id, value: planKey(g), checked: Boolean(state.plan[planKey(g)]) }),
        h('label', { for: id }, h('span', { class: 'wk' }, `Week ${g.week || i + 1}`), h('b', {}, g.skill))),
      h('p', {}, g.why),
      h('p', { class: 'step' }, 'Do this: ', g.firstStep),
      (g.resources || []).length ? h('ul', { class: 'res' }, g.resources.map((r) =>
        h('li', {}, h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.label)))) : null);
  }));
  if (!f.gapPlan.length) $('#fit-gaps').append(h('li', { class: 'muted' }, 'No gaps found for this JD. Apply with confidence.'));
  renderPlanProgress();
}

// -------------------------------------------------------------- interview --
const DIFF_NAMES = ['', 'Warm-up', 'Fresher', 'Placement-ready', 'Tough', 'Senior'];
const HF_SECONDS = 55; // Gnani takes up to ~1 minute of audio per request
let hf = null; // the hands-free listening session, when one is open
const ivLang = () => state.interview.lang || (state.lang !== 'indic-auto' ? state.lang : 'en-IN');

function stopHandsFree() {
  hf?.stop();
  stopSpeaking();
}

async function handsFreeCycle() {
  const q = state.interview.current;
  if (!q || hf) return;
  const asked = q.text;
  const still = () => state.handsFree && currentView === 'interview' && state.interview.current?.text === asked;
  await speak(q.text, q.lang || ivLang());
  if (!still()) return;
  const timer = $('#iv-timer');
  const mic = $('#iv-mic');
  const label = mic.querySelector('.mic-label');
  let left = HF_SECONDS;
  const paint = () => { timer.textContent = `0:${String(Math.max(0, left)).padStart(2, '0')}`; timer.classList.toggle('low', left <= 10); };
  try {
    hf = await startListening({ lang: ivLang(), maxSeconds: HF_SECONDS, silenceMs: 2600, label: 'answer → text' });
  } catch (e) {
    toast(micError(e));
    state.handsFree = false; $('#iv-hands').checked = false; save();
    return;
  }
  timer.hidden = false; paint();
  mic.classList.add('on'); label.textContent = 'Listening… tap when done';
  const tick = setInterval(() => { left--; paint(); }, 1000);
  let text = '';
  const session = hf;
  try { text = await hf.done; } catch (e) { toast(e.message); }
  finally { clearInterval(tick); timer.hidden = true; mic.classList.remove('on'); label.textContent = 'Answer by voice'; hf = null; }
  $('#iv-answer').voiceSecs = session.seconds();
  if (!still()) return;
  if (text.split(/\s+/).filter(Boolean).length < 3) return toast('I did not catch that. Tap "Answer by voice" or type, then submit.');
  $('#iv-answer').value = text;
  await busy($('#iv-submit'), () => turn(text));
}

function initInterview() {
  // In hands-free mode the mic button means "I'm done answering".
  $('#iv-mic').addEventListener('click', (e) => {
    if (!hf) return;
    e.stopImmediatePropagation();
    $('#iv-mic .mic-label').textContent = 'Transcribing…';
    hf.stop();
  });
  wireMic($('#iv-mic'), $('#iv-answer'), ivLang);
  $('#iv-lang').value = ivLang();
  $('#iv-lang').addEventListener('change', (e) => { state.interview.lang = e.target.value; save(); });
  $('#iv-hands').checked = state.handsFree;
  $('#iv-hands').addEventListener('change', (e) => {
    state.handsFree = e.target.checked;
    save();
    if (state.handsFree && state.interview.current) handsFreeCycle();
    if (!state.handsFree) stopHandsFree();
  });
  leaveHooks.push((to) => { if (to !== 'interview') stopHandsFree(); });
  $('#iv-start').addEventListener('click', (e) => busy(e.target, () => turn()));
  $('#iv-submit').addEventListener('click', (e) => busy(e.target, () => {
    const a = $('#iv-answer').value.trim();
    if (a.split(/\s+/).length < 3) return toast('Give a fuller answer first');
    return turn(a);
  }));
  $('#iv-hear').addEventListener('click', () => speak(state.interview.current?.text, state.interview.current?.lang || ivLang()));
  $('#iv-reset').addEventListener('click', () => {
    stopHandsFree();
    state.interview = { history: [], difficulty: 2, current: null, lang: state.interview.lang };
    save(); renderInterview();
  });
  renderInterview();
}
async function turn(answer) {
  if (!state.profile) return toast('Build your profile first');
  const iv = state.interview;
  const coach = answer ? speechStats(answer, $('#iv-answer').voiceSecs || 0) : null;
  try {
    const r = await api('/api/interview/turn', {
      profile: fullProfile(),
      history: iv.history.map(({ q, a, score, difficulty }) => ({ q, a, score, difficulty })),
      difficulty: iv.difficulty,
      question: answer ? iv.current?.text : '',
      questionSkill: answer ? iv.current?.skill : '',
      answer: answer || '',
      lang: ivLang(),
    }, answer ? 'grade + next question' : 'first question');
    if (answer && r.grade) {
      const at = Date.now();
      iv.history.push({ q: iv.current.text, a: answer, score: r.grade.score, difficulty: iv.difficulty, feedback: r.grade.feedback, lang: ivLang(), at,
        skill: iv.current.type === 'behavioral' ? 'Behavioural' : iv.current.skill || '',
        coach: { words: coach.words, wpm: coach.wpm, fillers: coach.fillerCount } });
      state.progress.scores.push({ at, score: r.grade.score, difficulty: iv.difficulty });
      state.progress.scores = state.progress.scores.slice(-200);
      showGrade(r.grade, r.difficulty - iv.difficulty, coach);
      mockInterview(r.grade.score);
    }
    iv.difficulty = r.difficulty;
    iv.current = r.question;
    $('#iv-answer').value = '';
    $('#iv-answer').voiceSecs = 0;
    save();
    renderInterview();
    if (r.question.lang && r.question.lang !== ivLang()) toast('AI is offline, so this question is in English');
    if (state.handsFree) handsFreeCycle();
    else if (!saveData()) speak(r.question.text, r.question.lang || ivLang());
  } catch (err) { toast(err.message); }
}
function showGrade(g, delta, coach) {
  const box = $('#iv-grade');
  box.hidden = false;
  const strong = h('strong', {}, '0/10');
  box.replaceChildren(...[
    h('div', { class: 'grade-top' }, strong, h('span', {}, delta > 0 ? 'Next one: harder' : delta < 0 ? 'Next one: easier' : 'Next one: same level')),
    h('p', {}, g.feedback),
    g.strengths.length ? h('p', { class: 'ok' }, 'Strong: ', g.strengths.join(' · ')) : null,
    g.improve.length ? h('ul', {}, g.improve.map((x) => h('li', {}, x))) : null,
    coach ? coachBlock(coach) : null,
  ].filter(Boolean));
  box.classList.remove('arrive'); void box.offsetWidth; box.classList.add('arrive');
  countUp(strong, g.score, (v) => `${v}/10`, 700);
}
const PACE = { slow: 'a bit slow', fast: 'a bit fast', good: 'comfortable' };
function coachBlock(c) {
  const stat = (k, v, note, tone) => h('div', { class: `cstat ${tone || ''}` }, h('small', {}, k), h('b', {}, v), note ? h('span', {}, note) : null);
  return h('div', { class: 'coach' },
    h('p', { class: 'coach-k' }, 'Speaking coach'),
    h('div', { class: 'cstats' },
      c.wpm != null ? stat('Pace', `${c.wpm} wpm`, PACE[c.pace], c.pace === 'good' ? 'ok' : 'warn') : stat('Pace', 'typed', 'answer by voice to measure'),
      stat('Fillers', String(c.fillerCount), c.fillers.slice(0, 3).map((x) => `${x.word} ×${x.n}`).join(', ') || 'none caught', c.fillerCount >= 3 ? 'warn' : 'ok'),
      stat('Length', `${c.words} words`, c.seconds ? `${c.seconds} s` : c.length === 'good' ? 'about right' : c.length, c.length === 'good' ? 'ok' : 'warn')),
    h('ul', { class: 'coach-tips' }, c.tips.map((t) => h('li', {}, t))),
    h('p', { class: 'hint' }, 'Counted from the transcript. Speech-to-text can drop some fillers, so the real number may be higher.'));
}
function renderInterview() {
  const iv = state.interview;
  document.querySelectorAll('#diff li').forEach((li, i) => li.classList.toggle('on', i < iv.difficulty));
  $('#diff-label').textContent = DIFF_NAMES[iv.difficulty];
  $('#iv-idle').hidden = Boolean(iv.current);
  $('#iv-live').hidden = !iv.current;
  if (!iv.current) $('#iv-grade').hidden = true;
  if (iv.current) {
    $('#iv-q').textContent = iv.current.text;
    $('#iv-type').textContent = iv.current.type === 'behavioral' ? 'Behavioural' : iv.current.skill || 'Technical';
  }
  $('#iv-history').replaceChildren(...[...iv.history].reverse().map((t) =>
    h('li', {}, h('div', { class: 'grade-top' }, h('b', {}, `${t.score}/10`), h('small', {}, `level ${t.difficulty}`)), h('p', {}, t.q), h('small', { class: 'muted' }, t.feedback || ''))));
  renderIvStats();
}

// --------------------------------------------------------------------- gd --
const THINK_SECONDS = 10;
const OPENING_MS = 6000; // the pause after AI turns in which the student can jump in
let gdSetup = { topics: [], personas: [] };
let gd = { on: false };
const persona = (id) => gdSetup.personas.find((p) => p.id === id);
const firstName = () => (fullProfile()?.name || '').trim().split(/\s+/)[0] || '';
const GD_STANCE = { for: 'For', against: 'Against', balanced: 'Balanced', you: 'You' };

async function initGD() {
  try { gdSetup = await (await fetch('/api/gd/setup')).json(); } catch { /* offline */ }
  $('#gd-topic').replaceChildren(...gdSetup.topics.map((t) => h('option', { value: t }, t)));
  $('#gd-lang').value = ivLang();
  $('#gd-fast').checked = !status.voice.tts || saveData();
  $('#gd-start').addEventListener('click', startGD);
  $('#gd-end').addEventListener('click', () => endGD(true));
  $('#gd-again').addEventListener('click', () => { $('#gd-result').hidden = true; $('#gd-setup').hidden = false; });
  $('#gd-mic').addEventListener('click', jumpIn);
  $('#gd-say').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    userSays(e.target.value.trim());
    e.target.value = '';
  });
  leaveHooks.push((to) => { if (to !== 'gd' && gd.on) { endGD(false); toast('GD stopped because you left the page'); } });
  if (state.gd?.score) renderGDResult(state.gd);
}

function renderSeats(speaking) {
  const you = { id: 'you', name: firstName() || 'You', stance: 'you' };
  $('#gd-seats').replaceChildren(...[...gdSetup.personas, you].map((p) =>
    h('li', { class: `seat${p.id === speaking ? ' speaking' : ''}${p.id === 'you' ? ' me' : ''}` },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, p.name[0]),
      p.id === speaking ? h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')) : null,
      h('span', { class: 'seat-name' }, p.name),
      h('small', {}, p.id === speaking ? 'speaking' : GD_STANCE[p.stance] || ''))));
}

function addTurn(who, text) {
  gd.transcript.push({ who, text });
  const p = who === 'you' ? { name: firstName() || 'You' } : persona(who);
  $('#gd-feed').append(h('li', { class: who === 'you' ? 'me' : '' }, h('b', {}, p?.name || who), ' ', text));
  $('#gd-feed').lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function paintClock() {
  const left = Math.max(0, Math.round((gd.ends - Date.now()) / 1000));
  $('#gd-clock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const thinking = Date.now() < gd.thinkUntil && !gd.transcript.length;
  $('#gd-phase').textContent = thinking ? `Think ${Math.ceil((gd.thinkUntil - Date.now()) / 1000)}s` : left <= 60 ? 'Last minute: sum up' : 'Live';
  if (!left) endGD(true);
}

function openWindow(ms = OPENING_MS) {
  if (!gd.on) return;
  const w = $('#gd-window');
  w.hidden = false;
  w.classList.remove('run');
  void w.offsetWidth; // restart the bar animation
  w.classList.add('run');
  clearTimeout(gd.wait);
  gd.wait = setTimeout(aiContinue, ms);
}
function closeWindow() { clearTimeout(gd.wait); $('#gd-window').hidden = true; }

function startGD() {
  if (!gdSetup.personas.length) return toast('GD needs the Saathi server. Check your connection.');
  gd = {
    on: true, transcript: [], gen: 0, fetching: false, listening: null, again: false,
    topic: $('#gd-topic').value, lang: $('#gd-lang').value, fast: $('#gd-fast').checked,
    ends: Date.now() + (Number($('#gd-len').value) + THINK_SECONDS) * 1000,
    thinkUntil: Date.now() + THINK_SECONDS * 1000,
  };
  $('#gd-setup').hidden = true;
  $('#gd-result').hidden = true;
  $('#gd-live').hidden = false;
  $('#gd-topic-live').textContent = gd.topic;
  $('#gd-feed').replaceChildren();
  renderSeats(null);
  gd.clock = setInterval(paintClock, 1000);
  paintClock();
  clearTimeout(gd.wait);
  gd.wait = setTimeout(aiContinue, THINK_SECONDS * 1000);
}

// AI participants take the floor: fetch 1-2 turns, speak them in order.
async function aiContinue() {
  if (!gd.on || gd.listening) return;
  if (gd.fetching) { gd.again = true; return; }
  closeWindow();
  gd.fetching = true;
  const gen = gd.gen;
  let r;
  try {
    r = await api('/api/gd/turn', { topic: gd.topic, lang: gd.lang, userName: firstName(), transcript: gd.transcript }, 'GD turn');
  } catch (e) {
    gd.fetching = false;
    toast(e.message);
    return openWindow(9000);
  }
  gd.fetching = false;
  if (!gd.on) return;
  if (gd.again) { gd.again = false; return aiContinue(); } // the student spoke while we were fetching
  if (!gd.fast) r.turns.forEach((t) => prefetchSpeech(t.text, gd.lang, persona(t.speaker)?.voice));
  for (const t of r.turns) {
    if (!gd.on || gd.listening || gen !== gd.gen) return;
    const p = persona(t.speaker);
    addTurn(t.speaker, t.text);
    renderSeats(t.speaker);
    await speak(t.text, gd.lang, { voice: p?.voice, browserPitch: p?.pitch || 1, browserOnly: gd.fast });
    if (gen !== gd.gen) return; // cut off mid-sentence
    renderSeats(null);
  }
  if (gd.on && !gd.listening) openWindow();
}

async function jumpIn() {
  if (!gd.on) return;
  const mic = $('#gd-mic');
  const label = mic.querySelector('.mic-label');
  if (gd.listening) { label.textContent = 'Transcribing…'; return gd.listening.stop(); }
  gd.gen++; // anything the AI was about to say is dropped
  closeWindow();
  stopSpeaking();
  try {
    gd.listening = await startListening({ lang: gd.lang, maxSeconds: 45, silenceMs: 2200, label: 'GD speech → text' });
  } catch (e) {
    toast(micError(e));
    return openWindow();
  }
  mic.classList.add('on');
  label.textContent = 'Speaking… tap when done';
  renderSeats('you');
  let text = '';
  try { text = await gd.listening.done; } catch (e) { toast(e.message); }
  finally { gd.listening = null; mic.classList.remove('on'); label.textContent = 'Jump in'; renderSeats(null); }
  if (text) userSays(text);
  else openWindow();
}

function userSays(text) {
  if (!gd.on) return;
  gd.gen++;
  closeWindow();
  stopSpeaking();
  renderSeats(null);
  addTurn('you', text);
  aiContinue();
}

async function endGD(score) {
  if (!gd.on) return;
  gd.on = false;
  clearInterval(gd.clock);
  closeWindow();
  gd.listening?.stop();
  stopSpeaking();
  $('#gd-live').hidden = true;
  const spoke = gd.transcript.some((t) => t.who === 'you');
  if (!score || !spoke) {
    if (score) toast('You did not speak, so there is nothing to score. Start again and jump in.');
    $('#gd-setup').hidden = false;
    return;
  }
  $('#gd-result').hidden = false;
  $('#gd-verdict').textContent = 'The panel is scoring you…';
  try {
    const r = await api('/api/gd/score', { topic: gd.topic, lang: gd.lang, transcript: gd.transcript }, 'GD score');
    const at = Date.now();
    state.gd = { topic: gd.topic, at, score: r, transcript: gd.transcript.slice(-60) };
    state.progress.gds.push({ at, score: r.overall });
    state.progress.gds = state.progress.gds.slice(-100);
    save();
    renderGDResult(state.gd);
    mockDone('gd', Math.round(r.overall * 10));
  } catch (e) {
    toast(e.message);
    $('#gd-result').hidden = true;
    $('#gd-setup').hidden = false;
  }
}

const GD_PARTS = [['participation', 'Participation'], ['initiative', 'Initiative'], ['content', 'Content (counts double)'], ['listening', 'Listening to others'], ['summary', 'Summing up']];
function renderGDResult(g) {
  const r = g.score;
  $('#gd-setup').hidden = true;
  $('#gd-result').hidden = false;
  setScore($('#gd-score'), r.overall, Math.round(r.overall * 10));
  $('#gd-verdict').textContent = r.verdict;
  const m = r.metrics;
  $('#gd-stats').textContent = `You spoke ${m.turns} time${m.turns === 1 ? '' : 's'}, ${m.share}% of all talk (a fair share in a group of four is about 25%).${m.opened ? ' You opened the discussion.' : ''}`;
  $('#gd-parts').replaceChildren(...GD_PARTS.map(([k, label]) => {
    const fill = h('i');
    fill.style.setProperty('--w', `${r.parts[k] * 10}%`);
    return h('li', {}, h('span', {}, label), h('span', { class: 'bar', role: 'img', 'aria-label': `${r.parts[k]} out of 10` }, fill), h('b', {}, `${r.parts[k]}/10`));
  }));
  $('#gd-best').textContent = r.bestPoint ? `Your best point: ${r.bestPoint}` : '';
  $('#gd-strengths').replaceChildren(...r.strengths.map((s) => h('li', {}, s)));
  $('#gd-improve').replaceChildren(...r.improve.map((s) => h('li', {}, s)));
}

// ------------------------------------------------------------------- team --
function initTeam() {
  $('#idea').value = state.idea;
  $('#idea').addEventListener('input', (e) => { state.idea = e.target.value; save(); });
  $('#team-go').addEventListener('click', (e) => busy(e.target, async () => {
    if (!state.profile) return toast('Build your profile first');
    try {
      state.team = await api('/api/team/match', { profile: fullProfile(), idea: $('#idea').value, consent: $('#consent').checked, memberId: state.memberId }, 'team match');
      save();
      renderTeam();
    } catch (err) { toast(err.message); }
  }));
  $('#c-copy').addEventListener('click', async () => { await navigator.clipboard.writeText(charterMd()); toast('Charter copied'); });
  renderTeam();
}
function renderTeam() {
  const t = state.team;
  $('#team-out').hidden = !t;
  if (!t) return;
  $('#matches').replaceChildren(...t.matches.map((m) =>
    h('li', { class: 'card' },
      h('div', { class: 'grade-top' }, h('b', {}, m.name), m.sharedInterest ? h('span', { class: 'chip ok' }, 'shared interest') : null),
      h('p', {}, m.reason),
      h('div', { class: 'chips' }, m.skills.map((s) => h('span', { class: 'chip' }, s))),
      h('small', { class: 'muted' }, `Wants to build: ${m.idea}`))));
  const c = t.charter;
  $('#c-name').textContent = c.teamName;
  $('#c-pitch').textContent = c.pitch;
  $('#c-roles').replaceChildren(...c.roles.map((r) => h('li', {}, h('b', {}, r.member), ` · ${r.role}: ${r.owns}`)));
  $('#c-plan').replaceChildren(...c.plan.map((p) => h('li', {}, h('b', {}, p.window), ` ${p.goal}`)));
  $('#c-channels').replaceChildren(...c.channels.map((ch) => h('li', {}, h('b', {}, ch.name), ` ${ch.purpose}`, h('br'), h('small', {}, `Agent: ${ch.agentTask}`))));
}
function charterMd() {
  const c = state.team?.charter;
  if (!c) return '';
  return [`# ${c.teamName}`, '', c.pitch, '', '## Roles', ...c.roles.map((r) => `- **${r.member}**: ${r.role}. Owns ${r.owns}`),
    '', '## 36-hour plan', ...c.plan.map((p) => `- **${p.window}**: ${p.goal}`),
    '', '## Teamski channels', ...c.channels.map((ch) => `- **${ch.name}**: ${ch.purpose}\n  - Agent task: ${ch.agentTask}`), ''].join('\n');
}

// ----------------------------------------------------------------- resume --
// One resume model for the general PDF, the tailored PDF and the ResumeFit copy.
function resumeModel(tailored) {
  const p = fullProfile();
  if (!p) return null;
  const f = tailored ? state.fit : null;
  const bullets = f?.bullets?.length ? f.bullets
    : state.fit?.bullets?.length && !tailored ? state.fit.bullets
    : p.projects.map((x) => `${x.title}: ${x.description}${x.impact ? ` (${x.impact})` : ''}`);
  const names = p.skills.map((s) => s.name);
  const lowerSet = new Set((f?.matched || []).map((s) => s.toLowerCase()));
  const skills = f ? [...names.filter((n) => lowerSet.has(n.toLowerCase())), ...names.filter((n) => !lowerSet.has(n.toLowerCase()))] : names;
  return {
    name: p.name || 'Your Name', headline: p.headline, target: f?.role || '',
    summary: (f?.summary || p.summary), education: p.education, skills, bullets, goals: p.goals,
    github: state.github ? `github.com/${state.github.user}` : '',
  };
}
function printResume(tailored) {
  if (tailored && !state.fit) return toast('Check your fit for a job first');
  const r = resumeModel(tailored);
  if (!r) return toast('Build your profile first');
  $('#print-resume').replaceChildren(...[
    h('h1', {}, r.name), h('p', { class: 'r-head' }, r.headline),
    r.target ? h('p', { class: 'r-target' }, `Applying for: ${r.target}`) : null,
    h('h2', {}, 'Summary'), h('p', {}, r.summary),
    r.education ? [h('h2', {}, 'Education'), h('p', {}, r.education)] : null,
    h('h2', {}, 'Skills'), h('p', {}, r.skills.join(' · ')),
    h('h2', {}, 'Projects & experience'), h('ul', {}, r.bullets.map((b) => h('li', {}, b))),
    r.goals && !r.target ? [h('h2', {}, 'Looking for'), h('p', {}, r.goals)] : null,
    r.github ? h('p', { class: 'r-foot' }, r.github) : null,
  ].flat().filter(Boolean));
  window.print();
}
function resumeMarkdown() {
  const r = resumeModel(true);
  if (!r) return '';
  return [`# ${r.name}`, r.headline, r.target ? `*Applying for: ${r.target}*` : '', '## Summary', r.summary,
    r.education ? `## Education\n${r.education}` : '', '## Skills', r.skills.join(', '),
    '## Projects & experience', ...r.bullets.map((b) => `- ${b}`), r.github].filter(Boolean).join('\n\n');
}

// ----------------------------------------------------------------- export --
const redact = (t) => String(t)
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
  .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[AADHAAR]')
  .replace(/(?:\+?91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g, '[PHONE]')
  .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[PAN]');

function initExport() {
  $('#x-resume').addEventListener('click', () => printResume(false));
  $('#x-fueler').addEventListener('click', async () => {
    const p = fullProfile();
    if (!p?.projects.length) return toast('Add at least one project to your profile');
    const md = p.projects.map((x) => [`## ${x.title}`, `**What I built:** ${x.description}`,
      x.impact ? `**Result:** ${x.impact}` : '', x.skills.length ? `**Stack:** ${x.skills.join(', ')}` : ''].filter(Boolean).join('\n')).join('\n\n');
    await navigator.clipboard.writeText(md);
    toast('Proof-of-work cards copied: paste them into Fueler');
  });
  $('#x-dataset').addEventListener('click', () => {
    const hist = state.interview.history;
    if (!hist.length) return toast('Answer a few interview questions first');
    const lines = hist.map((t) => JSON.stringify({
      messages: [
        { role: 'system', content: `Campus placement interview, difficulty ${t.difficulty}/5.` },
        { role: 'assistant', content: t.q },
        { role: 'user', content: redact(t.a) },
      ],
      metadata: { score: t.score, feedback: t.feedback || '', source: 'saathi' },
    }));
    download('saathi-interview-dataset.jsonl', lines.join('\n') + '\n', 'application/jsonl');
  });
  const out = $('#x-adaption-out');
  const renderAdaption = () => {
    const a = state.adaption;
    out.hidden = !a;
    if (!a) return;
    const est = a.estimate ? `Estimated ${a.estimate.credits} credit${a.estimate.credits === 1 ? '' : 's'}, about ${a.estimate.minutes} min.` : '';
    const q = a.quality ? ` Quality ${a.quality.before} to ${a.quality.after}.` : '';
    out.replaceChildren(
      h('p', {}, h('b', {}, `${a.rows} answers uploaded`), ` · status: ${a.status}${a.percent != null && a.status === 'running' ? ` (${a.percent}%)` : ''}`),
      h('p', { class: 'muted' }, `Dataset ${a.dataset_id}. ${est}${q}`),
      h('div', { class: 'x-btns' },
        a.status === 'awaiting_input' && !a.run && !status.adaptionRun ? h('span', { class: 'muted' }, 'Running is turned off on this public demo; the estimate above is free.') : null,
        a.status === 'awaiting_input' && !a.run && status.adaptionRun ? h('button', { class: 'btn small primary', onclick: (e) => busy(e.currentTarget, runAdaption) },
          `Run adaptation${a.estimate ? ` (${a.estimate.credits} credit${a.estimate.credits === 1 ? '' : 's'})` : ''}`) : null,
        h('button', { class: 'btn small', onclick: (e) => busy(e.currentTarget, checkAdaption) }, 'Check status')));
  };
  const fail = (e) => toast(e.message || 'Adaption request failed');
  const checkAdaption = async () => {
    try {
      const s = await api('/api/adaption/status', { dataset_id: state.adaption.dataset_id });
      Object.assign(state.adaption, { status: s.status, percent: s.percent, quality: s.quality });
      save(); renderAdaption();
    } catch (e) { fail(e); }
  };
  const runAdaption = async () => {
    const a = state.adaption;
    if (!confirm(`Run Adaption on ${a.rows} answers? This spends credits from the Adaption account on this server${a.estimate ? ` (about ${a.estimate.credits})` : ''}.`)) return;
    try {
      const r = await api('/api/adaption/adapt', { dataset_id: a.dataset_id });
      Object.assign(a, { run: r.run_id || true, status: 'running' });
      save(); renderAdaption();
      toast(`Adaption is running, about ${r.minutes ?? a.estimate?.minutes ?? '?'} min`);
    } catch (e) { fail(e); }
  };
  $('#x-adaption-consent').addEventListener('change', (e) => { $('#x-adaption').disabled = !e.currentTarget.checked; });
  $('#x-adaption').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    if (!$('#x-adaption-consent').checked) return toast('Tick the box to agree before sending');
    const hist = state.interview.history;
    if (hist.length < 2) return toast('Answer at least two interview questions first');
    try {
      // The server redacts emails, phones and IDs; it never sees the profile, so drop the name here.
      const names = (fullProfile()?.name || '').split(/\s+/).filter((w) => w.length > 1)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const strip = (t) => names.length ? String(t || '').replace(new RegExp(`(?<![\\w.+-])(${names.join('|')})\\b(?![\\w.+-]*@)`, 'gi'), '[NAME]') : t;
      const r = await api('/api/adaption/dataset', { history: hist.map((t) => ({ ...t, a: strip(t.a) })) });
      state.adaption = { dataset_id: r.dataset_id, rows: r.rows, status: r.status, estimate: r.estimate, run: null, quality: null, percent: null };
      save(); renderAdaption();
      toast(r.error_message ? `Adaption could not read the file: ${r.error_message}` : 'Uploaded to Adaption');
    } catch (err) { fail(err); }
  }));
  renderAdaption();
  $('#x-charter').addEventListener('click', () => {
    if (!state.team) return toast('Find your team first');
    download('team-charter.md', charterMd(), 'text/markdown');
  });
  $('#x-forget').addEventListener('click', () => {
    if (!confirm('Delete your profile, interview history and team from this browser?')) return;
    localStorage.removeItem(KEY);
    location.reload();
  });
}

// ------------------------------------------------------------------- home --
const SECTION_NAMES = { quant: 'Quantitative', logical: 'Logical reasoning', verbal: 'Verbal ability' };
let daily = null; // today's question from the server

function initHome() {
  $('#home-sample').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    $('#transcript').value = SAMPLE;
    state.transcript = SAMPLE;
    await buildProfile();
  }));
  $('#home-next').addEventListener('click', (e) => show(e.currentTarget.dataset.to));
  $('#track').addEventListener('change', (e) => {
    if (!e.target.matches('input[type=checkbox]') || !state.track) return;
    state.track.done[e.target.value] = e.target.checked;
    save();
    renderTrack();
  });
  loadDaily();
  renderHome();
}

function nextStep() {
  const pr = state.progress;
  if (!state.fit) return ['See how you match a real job, and get a free plan for what is missing.', 'Check a job', 'fit'];
  if (!pr.apt.length) return ['Most drives open with an aptitude test. Try a timed one: 10 questions, 10 minutes.', 'Take the aptitude test', 'aptitude'];
  if (!state.interview.history.length) return ['Practise the interview. Questions come from your own projects.', 'Start an interview', 'interview'];
  if (!pr.gds.length) return ['Try a group discussion with three AI candidates. Speak first for initiative marks.', 'Start a GD', 'gd'];
  if (!pr.mock.length) return ['You have tried the rounds one by one. Now run them back to back, like the real day.', 'Start a mock placement day', 'mock'];
  return ['Keep your streak going with today’s question, then sharpen your weakest round.', 'Run another mock day', 'mock'];
}

function renderHome() {
  const p = fullProfile();
  $('#home-new').hidden = Boolean(p);
  $('#home-back').hidden = !p;
  if (p) {
    $('#home-name').textContent = (p.name || '').trim().split(/\s+/)[0] || 'friend';
    const [text, label, to] = nextStep();
    $('#home-next-text').textContent = text;
    const b = $('#home-next');
    b.dataset.to = to;
    b.replaceChildren(label, ' ', s('svg', { class: 'ic', 'aria-hidden': 'true' }, s('use', { href: '#i-arrow' })));
  }
  renderReady();
  renderStreak();
  renderTrack();
  renderTools();
}

// ---- today's question
async function loadDaily() {
  daily = dailyQuestion(dayKey()); // bundled bank: works offline
  renderDaily();
}
function renderDaily() {
  const box = $('#daily');
  const today = dayKey();
  const done = state.daily[today];
  const head = (tag) => h('div', { class: 'daily-top' }, h('h2', { class: 'h3' }, 'Today’s question'), tag ? h('span', { class: 'tag' }, tag) : null);
  if (!daily?.question) {
    box.replaceChildren(head(), h('p', { class: 'muted' }, 'Today’s question needs a connection. Your streak is saved in this browser.'));
    return;
  }
  const q = daily.question;
  const opts = h('div', { class: 'apt-opts', role: 'group', 'aria-label': 'Options' }, q.options.map((o, i) => {
    const cls = done ? (i === done.answer ? 'right' : i === done.choice ? 'wrong' : 'dim') : '';
    return h('button', { class: `opt ${cls}`, disabled: Boolean(done), onclick: () => answerDaily(q, i) },
      h('span', { class: 'opt-k' }, 'ABCD'[i]), h('span', {}, o));
  }));
  box.replaceChildren(...[head(SECTION_NAMES[q.section]), h('p', { class: 'daily-q' }, q.q), opts,
    done ? h('div', { class: 'daily-res arrive' },
      h('p', { class: done.correct ? 'ok' : 'no' }, done.correct ? 'Correct.' : `Not quite. The answer is ${'ABCD'[done.answer]}.`),
      h('p', {}, done.explain),
      h('p', { class: 'hint' }, 'A new question every day. Come back tomorrow to keep your streak.')) : null].filter(Boolean));
}
async function answerDaily(q, choice) {
  document.querySelectorAll('#daily .opt').forEach((b) => (b.disabled = true));
  try {
    const r = gradeTest({ answers: [{ id: q.id, choice }] });
    const x = r.results[0];
    state.daily[dayKey()] = { id: q.id, choice, answer: x.answer, correct: x.correct, explain: x.explain };
    save();
    renderDaily();
    renderStreak(true);
  } catch (e) {
    toast(e.message);
    renderDaily();
  }
}

// ---- streak: any practice counts (daily question, aptitude test, interview answer, GD)
function practiceDays() {
  const days = { ...state.daily };
  const pr = state.progress;
  for (const p of [...pr.scores, ...pr.gds, ...pr.apt, ...pr.coding, ...pr.hr]) days[dayKey(new Date(p.at))] = true;
  return days;
}
function renderStreak(pop = false) {
  const days = practiceDays();
  const today = dayKey();
  const n = streakOf(days, today);
  countUp($('#streak-n'), n, String, pop ? 600 : 0);
  $('#streak-unit').textContent = n === 1 ? 'day' : 'days';
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
  const long = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  $('#streak-week').replaceChildren(...lastWeek(today).map((k) => {
    const [y, m, d] = k.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const did = Boolean(days[k]);
    const li = h('li', { class: `${did ? 'did' : ''}${k === today ? ' today' : ''}${pop && k === today && did ? ' pop' : ''}`, 'aria-label': `${long.format(date)}: ${did ? 'practised' : 'no practice'}` },
      h('span', { class: 'mark' }), h('small', {}, fmt.format(date)));
    return li;
  }));
  $('#streak-share').hidden = !n;
  const best = bestStreak(days);
  $('#streak-best').textContent = !n ? 'Answer today’s question to start a streak.'
    : !days[today] ? 'Practise today to keep it going.'
    : best > n ? `Your best is ${best} days.` : n > 1 ? 'Your best run yet.' : 'Day one. Come back tomorrow.';
}

// ---- placement track
function renderTrack() {
  const box = $('#track');
  const t = state.track;
  if (!t) {
    const type = h('select', { id: 'track-type' }, Object.entries(TRACKS).map(([k, v]) => h('option', { value: k }, v.name)));
    const date = h('input', { type: 'date', id: 'track-date', min: dayKey() });
    box.replaceChildren(
      h('h2', { class: 'h3' }, 'Plan for a placement drive'),
      h('p', { class: 'hint' }, 'Pick the kind of company and the drive date. Saathi lays out the rounds and what to practise for each.'),
      h('div', { class: 'track-form' },
        h('label', { class: 'lang' }, 'Company type', type),
        h('label', { class: 'lang' }, 'Drive date', date)),
      h('div', { class: 'row' }, h('button', {
        class: 'btn primary small',
        onclick: () => { state.track = { type: type.value, date: date.value, done: {} }; save(); renderTrack(); },
      }, 'Make my plan')));
    return;
  }
  const tr = TRACKS[t.type] || TRACKS.service;
  const d = daysUntil(t.date);
  const when = d == null ? 'No date set' : d > 1 ? `${d} days to go` : d === 1 ? 'Tomorrow' : d === 0 ? 'Today. All the best!' : 'Drive date has passed';
  const ready = tr.rounds.filter((r) => t.done[r.id]).length;
  box.replaceChildren(
    h('div', { class: 'track-top' },
      h('div', {}, h('h2', { class: 'h3' }, tr.name), h('p', { class: 'hint' }, tr.blurb)),
      h('span', { class: `countdown${d != null && d >= 0 && d <= 7 ? ' soon' : ''}` }, when)),
    h('ol', { class: 'rounds' }, tr.rounds.map((r) => h('li', {},
      h('label', { class: 'round-top' },
        h('input', { type: 'checkbox', value: r.id, checked: Boolean(t.done[r.id]) }),
        h('b', {}, r.round)),
      h('p', {}, r.tests),
      r.tool ? h('button', { class: 'btn small', onclick: () => show(r.tool) }, 'Practise this') : h('p', { class: 'muted' }, 'Practise this outside Saathi for now.')))),
    h('div', { class: 'track-foot' },
      h('span', { class: 'plan-progress' }, `${ready} of ${tr.rounds.length} rounds ready`),
      h('button', { class: 'btn quiet small', onclick: () => { state.track = null; save(); renderTrack(); } }, 'Change')));
}

// ---- practise a round
function renderTools() {
  const pr = state.progress;
  const avg = (a) => (a.length ? Math.round((a.slice(-5).reduce((n, x) => n + x.score, 0) / Math.min(5, a.length)) * 10) / 10 : null);
  const last10 = (a) => (a.length ? `Last: ${a.at(-1).score}/10` : 'Not tried yet');
  const tools = [
    ['mock', 'Mock placement day', 'Every round back to back, then one report card. About 25 minutes.', pr.mock.length ? `Last: ${pr.mock.at(-1).score}% overall` : 'Not tried yet'],
    ['coding', 'Coding round', 'Explain your approach out loud. No code needed.', last10(pr.coding)],
    ['hr', 'HR round', 'The classic questions, drafted from your profile.', last10(pr.hr)],
    ['aptitude', 'Aptitude test', 'Quant, logical and verbal, against the clock.', pr.apt.length ? `Last: ${pr.apt.at(-1).score}%` : 'Not tried yet'],
    ['gd', 'Group discussion', 'Three AI candidates, scored like a GD panel.', pr.gds.length ? `Last: ${pr.gds.at(-1).score}/10` : 'Not tried yet'],
    ['interview', 'Interview', 'Adapts to your answers, in your language.', pr.scores.length ? `Recent average: ${avg(pr.scores)}/10` : 'Not tried yet'],
  ];
  $('#tools').replaceChildren(...tools.map(([to, name, desc, stat]) =>
    h('li', { class: to === 'mock' ? 'feature' : '' }, h('button', { class: 'tool', onclick: () => show(to) },
      h('b', {}, name), h('span', {}, desc), h('small', { class: stat === 'Not tried yet' ? '' : 'has' }, stat)))));
}

// --------------------------------------------------------------- aptitude --
let apt = { on: false };
function initAptitude() {
  $('#apt-start').addEventListener('click', (e) => busy(e.currentTarget, startApt));
  $('#apt-prev').addEventListener('click', () => moveApt(-1));
  $('#apt-next').addEventListener('click', () => (apt.i === apt.qs.length - 1 ? finishApt(false) : moveApt(1)));
  $('#apt-finish').addEventListener('click', () => finishApt(false));
  $('#apt-again').addEventListener('click', () => { $('#apt-result').hidden = true; $('#apt-setup').hidden = false; });
  // Keys 1-4 or A-D pick an option, arrows move between questions.
  addEventListener('keydown', (e) => {
    if (!apt.on || currentView !== 'aptitude' || e.target.matches('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    const idx = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);
    if (idx >= 0 && idx < apt.qs[apt.i].options.length) { pickApt(idx); e.preventDefault(); }
    else if (e.key === 'ArrowRight' && apt.i < apt.qs.length - 1) moveApt(1);
    else if (e.key === 'ArrowLeft' && apt.i > 0) moveApt(-1);
  });
  if (state.apt) renderAptResult(state.apt, false);
}
async function startApt(opts = {}) {
  const section = opts.section || document.querySelector('input[name=apt-sec]:checked').value;
  const n = opts.n || Number($('#apt-n').value);
  const test = makeTest(section, n);
  const count = test.questions.length;
  apt = { on: true, section, qs: test.questions, i: 0, choice: new Array(count).fill(-1), ms: new Array(count).fill(0), shownAt: Date.now(), started: Date.now(), ends: Date.now() + count * 60_000 };
  $('#apt-setup').hidden = true;
  $('#apt-result').hidden = true;
  $('#apt-live').hidden = false;
  clearInterval(apt.clock);
  apt.clock = setInterval(paintAptClock, 1000);
  paintAptClock();
  renderAptQ(0);
}
function paintAptClock() {
  if (!apt.on) return;
  const left = Math.max(0, Math.round((apt.ends - Date.now()) / 1000));
  const el = $('#apt-clock');
  el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  el.parentElement.classList.toggle('low', left <= 60);
  if (!left) finishApt(true);
}
function renderAptQ(dir) {
  const q = apt.qs[apt.i];
  const total = apt.qs.length;
  $('#apt-count').textContent = `Question ${apt.i + 1} of ${total}`;
  $('#apt-dots').replaceChildren(...apt.qs.map((_, i) => h('li', { class: `${apt.choice[i] >= 0 ? 'done' : ''}${i === apt.i ? ' now' : ''}` })));
  $('#apt-sec').textContent = SECTION_NAMES[q.section];
  $('#apt-text').textContent = q.q;
  $('#apt-opts').replaceChildren(...q.options.map((o, i) => h('button', {
    class: `opt${apt.choice[apt.i] === i ? ' picked' : ''}`, role: 'radio', 'aria-checked': String(apt.choice[apt.i] === i), onclick: () => pickApt(i),
  }, h('span', { class: 'opt-k' }, 'ABCD'[i]), h('span', {}, o))));
  $('#apt-prev').disabled = apt.i === 0;
  const last = apt.i === total - 1;
  $('#apt-next').firstChild.textContent = last ? 'Finish and score ' : 'Next ';
  $('#apt-finish').hidden = last;
  const card = document.querySelector('.apt-q');
  if (dir) { card.dataset.dir = dir > 0 ? 'next' : 'prev'; card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap'); }
}
function pickApt(i) {
  apt.choice[apt.i] = i;
  document.querySelectorAll('#apt-opts .opt').forEach((b, j) => { b.classList.toggle('picked', j === i); b.setAttribute('aria-checked', String(j === i)); });
  $('#apt-dots').children[apt.i].classList.add('done');
}
function moveApt(step) {
  apt.ms[apt.i] += Date.now() - apt.shownAt;
  apt.shownAt = Date.now();
  apt.i = Math.min(apt.qs.length - 1, Math.max(0, apt.i + step));
  renderAptQ(step);
}
async function finishApt(timeUp) {
  if (!apt.on) return;
  const skipped = apt.choice.filter((c) => c < 0).length;
  if (!timeUp && skipped && !confirm(`${skipped} question${skipped > 1 ? 's are' : ' is'} unanswered. Finish anyway?`)) return;
  apt.on = false;
  clearInterval(apt.clock);
  apt.ms[apt.i] += Date.now() - apt.shownAt;
  if (timeUp) toast('Time is up. Here is how you did.');
  try {
    const r = gradeTest({ answers: apt.qs.map((q, i) => ({ id: q.id, choice: apt.choice[i], ms: apt.ms[i] })) });
    const at = Date.now();
    state.apt = { at, section: apt.section, seconds: Math.round((at - apt.started) / 1000), result: r };
    state.progress.apt.push({ at, score: r.percent, sec: Object.fromEntries(Object.entries(r.bySection).map(([k, v]) => [k, Math.round((v.right / v.total) * 100)])) });
    state.progress.apt = state.progress.apt.slice(-100);
    save();
    renderAptResult(state.apt, true);
    mockDone('aptitude', r.percent);
  } catch (e) {
    toast(e.message);
    apt.on = true; // let them try scoring again
  }
}
function renderAptResult(a, animate) {
  const r = a.result;
  $('#apt-live').hidden = true;
  $('#apt-setup').hidden = true;
  $('#apt-result').hidden = false;
  const sc = $('#apt-score');
  if (animate) setScore(sc, r.right, r.percent, (v) => `${v}/${r.total}`);
  else { sc.className = `score ${r.percent >= 70 ? 'good' : r.percent >= 40 ? 'mid' : 'low'}`; sc.style.setProperty('--p', r.percent); sc.querySelector('span').textContent = `${r.right}/${r.total}`; }
  $('#apt-verdict').textContent = r.percent >= 80 ? 'Placement-ready on this set.'
    : r.percent >= 60 ? 'Close. A little more practice on your weakest section.'
    : r.percent >= 40 ? 'Getting there. Read the working below, then try again.'
    : 'Take one section at a time and learn the shortcuts below.';
  const answered = r.results.filter((x) => x.choice >= 0).length;
  const avg = answered ? Math.round(r.results.reduce((n, x) => n + x.ms, 0) / r.results.length / 1000) : 0;
  $('#apt-stats').textContent = `Answered ${answered} of ${r.total} in ${Math.floor(a.seconds / 60)}:${String(a.seconds % 60).padStart(2, '0')}. About ${avg} s per question; placement tests allow about 60.`;
  $('#apt-parts').replaceChildren(...Object.values(r.bySection).map((p) => {
    const fill = h('i');
    fill.style.setProperty('--w', `${Math.round((p.right / p.total) * 100)}%`);
    return h('li', {}, h('span', {}, p.label), h('span', { class: 'bar', role: 'img', 'aria-label': `${p.right} of ${p.total} right` }, fill), h('b', {}, `${p.right}/${p.total}`));
  }));
  $('#apt-review').replaceChildren(...r.results.map((x, i) => h('li', { class: x.correct ? 'right' : x.choice < 0 ? 'skip' : 'wrong' },
    h('div', { class: 'grade-top' }, h('small', {}, `${i + 1} · ${SECTION_NAMES[x.section]}`), h('span', { class: 'rv-mark' }, x.correct ? 'Correct' : x.choice < 0 ? 'Skipped' : 'Wrong')),
    h('p', { class: 'rv-q' }, x.q),
    h('p', { class: 'rv-a' }, x.correct ? `Your answer: ${x.options[x.answer]}` : [x.choice >= 0 ? `You chose ${x.options[x.choice]}. ` : '', h('b', {}, `Answer: ${x.options[x.answer]}`)]),
    h('p', { class: 'rv-why' }, x.explain))));
}

// ----------------------------------------------------------------- coding --
const LEVEL = { easy: 'Easy', medium: 'Medium' };
const codeProb = () => CODING.find((p) => p.id === state.coding.id) || CODING[0];
function initCoding() {
  $('#code-prob').replaceChildren(...CODING.map((p) => h('option', { value: p.id }, `${p.title} · ${LEVEL[p.level]}`)));
  $('#code-prob').addEventListener('change', (e) => setProblem(e.target.value));
  $('#code-rand').addEventListener('click', () => setProblem(randomOther(CODING, codeProb().id)));
  $('#code-hear').addEventListener('click', () => { const p = codeProb(); speak([p.prompt, ...p.examples.map((e, i) => `${i ? 'Another example' : 'For example'}: ${e.say}`)].join(' '), 'en-IN'); });
  wireMic($('#code-mic'), $('#code-answer'), ivLang);
  $('#code-go').addEventListener('click', (e) => busy(e.currentTarget, gradeCode));
  setProblem(codeProb().id);
}
const randomOther = (list, id) => { const rest = list.filter((x) => x.id !== id); return rest[Math.floor(Math.random() * rest.length)].id; };
function setProblem(id) {
  state.coding.id = id;
  save();
  const p = codeProb();
  $('#code-prob').value = p.id;
  $('#code-level').textContent = LEVEL[p.level];
  $('#code-title').textContent = p.title;
  $('#code-prompt').textContent = p.prompt;
  $('#code-ex').replaceChildren(...p.examples.map((e, i) => h('div', { class: 'ex' },
    h('b', { class: 'ex-k' }, p.examples.length > 1 ? `Example ${i + 1}` : 'Example'),
    h('pre', {}, h('span', {}, 'Input:  '), e.input, '\n', h('span', {}, 'Output: '), e.output),
    h('p', {}, e.why))));
  $('#code-answer').value = '';
  $('#code-answer').voiceSecs = 0;
  $('#code-out').hidden = true;
}
async function gradeCode() {
  const p = codeProb();
  const answer = $('#code-answer').value.trim();
  if (answer.split(/\s+/).length < 5) return toast('Explain your approach in a few sentences first');
  try {
    const r = await api('/api/coding/grade', { id: p.id, answer, lang: ivLang() }, 'coding round');
    state.progress.coding.push({ at: Date.now(), score: r.score, title: p.title });
    state.progress.coding = state.progress.coding.slice(-100);
    save();
    const box = $('#code-out');
    const strong = h('strong', {}, '0/10');
    box.replaceChildren(...[
      h('div', { class: 'grade-top' }, strong, h('span', {}, r.approachOk ? 'Efficient approach' : 'Approach needs work')),
      h('p', {}, r.verdict),
      h('p', { class: 'cx' }, h('b', {}, 'Complexity'), ` You said: ${r.theirComplexity || 'not stated'}. Best known: ${r.model_answer.time} time, ${r.model_answer.space} space.`),
      r.strengths.length ? h('p', { class: 'ok' }, 'Strong: ', r.strengths.join(' · ')) : null,
      r.improve.length ? h('ul', {}, r.improve.map((x) => h('li', {}, x))) : null,
      h('details', { class: 'model' }, h('summary', {}, 'See the model approach'), h('p', {}, r.model_answer.approach), h('p', { class: 'hint' }, `Edge cases to mention: ${r.model_answer.edge.join(', ')}.`)),
      coachBlock(speechStats(answer, $('#code-answer').voiceSecs || 0)),
    ].filter(Boolean));
    box.hidden = false;
    box.classList.remove('arrive'); void box.offsetWidth; box.classList.add('arrive');
    countUp(strong, r.score, (v) => `${v}/10`, 700);
    box.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    mockDone('coding', r.score * 10);
  } catch (e) { toast(e.message); }
}

// --------------------------------------------------------------------- hr --
const hrQ = () => HR.find((x) => x.id === state.hr.id) || HR[0];
function initHR() {
  $('#hr-qs').append(...HR.map((q) => h('label', {}, h('input', { type: 'radio', name: 'hr-q', value: q.id, checked: q.id === hrQ().id }), h('span', {}, q.q))));
  $('#hr-qs').addEventListener('change', (e) => setHR(e.target.value));
  $('#hr-hear').addEventListener('click', () => speak(hrQ().q, 'en-IN'));
  $('#hr-draft-hear').addEventListener('click', () => speak(state.hr.drafts[hrQ().id], ivLang()));
  wireMic($('#hr-mic'), $('#hr-answer'), ivLang);
  $('#hr-draft-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    if (!state.profile) return toast('Build your profile first, so the draft is about you');
    try {
      const r = await api('/api/hr/draft', { id: hrQ().id, profile: fullProfile(), lang: ivLang() }, 'HR draft');
      state.hr.drafts[hrQ().id] = r.answer;
      save();
      renderHRDraft(true);
    } catch (err) { toast(err.message); }
  }));
  $('#hr-go').addEventListener('click', (e) => busy(e.currentTarget, reviewHR));
  setHR(hrQ().id);
}
function setHR(id) {
  state.hr.id = id;
  save();
  const q = hrQ();
  document.querySelectorAll('#hr-qs input').forEach((i) => (i.checked = i.value === id));
  $('#hr-q').textContent = q.q;
  $('#hr-tip').textContent = q.tip;
  $('#hr-answer').value = '';
  $('#hr-answer').voiceSecs = 0;
  $('#hr-out').hidden = true;
  renderHRDraft(false);
}
function renderHRDraft(fresh) {
  const d = state.hr.drafts[hrQ().id];
  const box = $('#hr-draft');
  box.replaceChildren(d ? h('p', { class: fresh ? 'arrive' : '' }, d) : h('p', { class: 'muted' }, 'No draft yet. Saathi writes about 45 seconds of speech from your profile.'));
  $('#hr-draft-hear').hidden = !d;
  $('#hr-draft-go').textContent = d ? 'Draft again' : 'Draft my answer';
}
async function reviewHR() {
  const answer = $('#hr-answer').value.trim();
  if (answer.split(/\s+/).length < 5) return toast('Give a fuller answer first');
  try {
    const r = await api('/api/hr/review', { id: hrQ().id, answer, lang: ivLang() }, 'HR feedback');
    state.progress.hr.push({ at: Date.now(), score: r.score });
    state.progress.hr = state.progress.hr.slice(-100);
    save();
    const box = $('#hr-out');
    const strong = h('strong', {}, '0/10');
    box.replaceChildren(...[
      h('div', { class: 'grade-top' }, strong, h('span', {}, hrQ().q)),
      h('p', {}, r.feedback),
      r.strengths.length ? h('p', { class: 'ok' }, 'Strong: ', r.strengths.join(' · ')) : null,
      r.improve.length ? h('ul', {}, r.improve.map((x) => h('li', {}, x))) : null,
      coachBlock(speechStats(answer, $('#hr-answer').voiceSecs || 0)),
    ].filter(Boolean));
    box.hidden = false;
    box.classList.remove('arrive'); void box.offsetWidth; box.classList.add('arrive');
    countUp(strong, r.score, (v) => `${v}/10`, 700);
    box.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    mockDone('hr', r.score * 10);
  } catch (e) { toast(e.message); }
}

// --------------------------------------------------------------- outreach --
function initOutreach() {
  $('#out-kind').replaceChildren(...Object.entries(OUTREACH).map(([k, v]) => h('option', { value: k }, v.label)));
  wireMic($('#out-mic'), $('#out-intent'), () => state.lang);
  $('#out-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    if (!state.profile) return toast('Build your profile first, so the message can mention your work');
    try {
      const r = await api('/api/outreach', { kind: $('#out-kind').value, target: $('#out-target').value, intent: $('#out-intent').value, profile: fullProfile() }, 'recruiter message');
      $('#out-subject').textContent = r.subject ? `Subject: ${r.subject}` : '';
      $('#out-subject').hidden = !r.subject;
      $('#out-message').textContent = r.message;
      $('#out-count').textContent = `${r.message.length} characters · ${r.message.split(/\s+/).length} words`;
      const box = $('#out-result');
      box.hidden = false;
      box.classList.remove('arrive'); void box.offsetWidth; box.classList.add('arrive');
    } catch (err) { toast(err.message); }
  }));
  $('#out-copy').addEventListener('click', async () => {
    const subj = $('#out-subject').hidden ? '' : `${$('#out-subject').textContent}\n\n`;
    try { await navigator.clipboard.writeText(subj + $('#out-message').textContent); toast('Copied. Read it once before you send it.'); }
    catch { toast('Copy was blocked by the browser'); }
  });
}

// ---------------------------------------------------------- placement cell --
const ROUND_NAMES = { aptitude: 'Aptitude', coding: 'Coding', interview: 'Technical interview', hr: 'HR round', gd: 'Group discussion' };
function cellStats() {
  const pr = state.progress;
  const recent = (a, k = 'score', mult = 1) => { const x = a.slice(-5); return x.length ? Math.round((x.reduce((n, p) => n + p[k], 0) / x.length) * mult) : null; };
  const days = practiceDays();
  const sections = {};
  for (const k of ['quant', 'logical', 'verbal']) {
    const xs = pr.apt.filter((p) => p.sec?.[k] != null).slice(-5).map((p) => p.sec[k]);
    sections[k] = xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  }
  return {
    rounds: { aptitude: recent(pr.apt), interview: recent(pr.scores, 'score', 10), gd: recent(pr.gds, 'score', 10), coding: recent(pr.coding, 'score', 10), hr: recent(pr.hr, 'score', 10) },
    sections, streak: streakOf(days), active7: lastWeek().filter((k) => days[k]).length,
  };
}
let cellTimer;
function syncCellSoon() {
  clearTimeout(cellTimer);
  cellTimer = setTimeout(() => {
    if (!state.cell || !navigator.onLine) return;
    fetch('/api/cell/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: state.cell.code, member: state.cellMember, stats: cellStats() }) }).catch(() => {});
  }, 4000);
}
function initCell() {
  $('#cell-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const r = await api('/api/cell/join', { code: $('#cell-code').value, member: state.cellMember, stats: cellStats() });
      state.cell = { code: r.code };
      save();
      renderCell(r);
    } catch (err) { toast(err.message); }
  }));
  $('#cell-view').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try { renderCellReport(await api(`/api/cell?code=${encodeURIComponent($('#cell-view-code').value.trim())}`)); }
    catch (err) { toast(err.message); }
  }));
  renderCell();
}
function renderCell(r) {
  const c = state.cell;
  $('#cell-join').hidden = Boolean(c);
  if (!c) { $('#cell-status').replaceChildren(); return; }
  $('#cell-status').replaceChildren(
    h('b', {}, `Joined ${c.code}. `),
    r ? `${r.students} student${r.students === 1 ? '' : 's'} so far${r.visible ? '. ' : '; the class report appears at 3. '}` : 'Your numbers update as you practise. ',
    h('button', { class: 'btn quiet small', onclick: async () => {
      await api('/api/cell/leave', { code: c.code, member: state.cellMember }).catch(() => {});
      state.cell = null; save(); renderCell(); toast('You left the class. Your numbers were removed.');
    } }, 'Leave'));
}
function renderCellReport(r) {
  const box = $('#cell-report');
  if (!r.ready) {
    box.replaceChildren(h('p', { class: 'hint' }, `${r.code}: ${r.students} of ${r.minGroup} students have joined. The class report appears once ${r.minGroup} have, so no one can be singled out.`));
    return;
  }
  const bar = (label, v) => {
    const fill = h('i');
    fill.style.setProperty('--w', `${v.avg ?? 0}%`);
    return h('li', {}, h('span', {}, label, h('small', {}, ` ${v.tried} tried`)), h('span', { class: 'bar', role: 'img', 'aria-label': v.avg == null ? 'no data' : `${v.avg}%` }, fill), h('b', {}, v.avg == null ? '–' : `${v.avg}%`));
  };
  box.replaceChildren(
    h('p', { class: 'cell-sum' }, h('b', {}, `${r.students} students`), ` · ${r.activeThisWeek} practised this week · median streak ${r.medianStreak} day${r.medianStreak === 1 ? '' : 's'}`),
    h('ul', { class: 'bars' }, Object.entries(r.rounds).map(([k, v]) => bar(ROUND_NAMES[k], v))),
    h('p', { class: 'hint' }, 'Aptitude sections'),
    h('ul', { class: 'bars' }, Object.entries(r.sections).map(([k, v]) => bar(SECTION_NAMES[k], v))),
    r.weakestRound ? h('p', { class: 'cell-callout' }, `Weakest round: ${ROUND_NAMES[r.weakestRound]}${r.weakestSection ? `. Weakest aptitude section: ${SECTION_NAMES[r.weakestSection]}` : ''}. A focused session on this would help the most.`)
      : h('p', { class: 'hint' }, 'Rounds show a “weakest” once at least 3 students have tried them.'));
}

// ------------------------------------------------------------- share card --
// A 1200×630 image (the size WhatsApp and LinkedIn preview well), drawn on a canvas.
async function shareCard({ kicker, big, unit = '', lines = [], text }) {
  try { await Promise.all(['800 100px "Bricolage Grotesque"', '600 30px "Public Sans"'].map((f) => document.fonts.load(f))); } catch { /* system fonts */ }
  const W = 1200, H = 630;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#16181d'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#23262d';
  for (let i = 22; i < W; i += 30) for (let j = 22; j < H; j += 30) { x.beginPath(); x.arc(i, j, 2, 0, Math.PI * 2); x.fill(); }
  // the logo bars
  x.fillStyle = '#f2b632';
  [[0, 24], [1, 48], [2, 66], [3, 44], [4, 20]].forEach(([i, hgt]) => { x.beginPath(); x.roundRect(72 + i * 18, 92 - hgt / 2, 10, hgt, 5); x.fill(); });
  x.fillStyle = '#fffdf6'; x.font = '800 46px "Bricolage Grotesque", sans-serif'; x.fillText('Saathi', 176, 108);
  x.fillStyle = '#c9c6bb'; x.font = '600 34px "Public Sans", sans-serif'; x.fillText(kicker, 72, 222);
  x.fillStyle = '#f2b632'; x.font = '800 190px "Bricolage Grotesque", sans-serif'; x.fillText(big, 64, 410);
  const bw = x.measureText(big).width;
  x.fillStyle = '#fffdf6'; x.font = '700 46px "Bricolage Grotesque", sans-serif'; x.fillText(unit, 64 + bw + 22, 410);
  x.fillStyle = '#c9c6bb'; x.font = '500 30px "Public Sans", sans-serif';
  lines.slice(0, 2).forEach((l, i) => x.fillText(l, 72, 478 + i * 42));
  x.fillStyle = '#fffdf6'; x.font = '600 28px "Public Sans", sans-serif';
  const url = location.host; x.fillText(url, W - 72 - x.measureText(url).width, H - 52);
  x.fillStyle = '#f2b632'; x.fillRect(0, H - 14, W, 14);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  const file = new File([blob], 'saathi-result.png', { type: 'image/png' });
  const msg = `${text} Practise free on Saathi: ${location.origin}`;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: msg }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: 'saathi-result.png' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  try { await navigator.clipboard.writeText(msg); toast('Image saved and a message copied. Share both on WhatsApp.'); } catch { toast('Image saved. Share it on WhatsApp.'); }
}
const firstOr = (fallback) => firstName() || fallback;
function initShare() {
  $('#apt-share').addEventListener('click', () => {
    const r = state.apt?.result; if (!r) return;
    shareCard({ kicker: `${firstOr('My')}${firstName() ? '’s' : ''} aptitude test`, big: `${r.right}/${r.total}`, unit: `${r.percent}%`,
      lines: [Object.values(r.bySection).map((p) => `${p.label} ${p.right}/${p.total}`).join(' · ')], text: `I scored ${r.right}/${r.total} on a timed placement aptitude test.` });
  });
  $('#gd-share').addEventListener('click', () => {
    const r = state.gd?.score; if (!r) return;
    shareCard({ kicker: `${firstOr('My')}${firstName() ? '’s' : ''} group discussion`, big: String(r.overall), unit: 'out of 10',
      lines: [state.gd.topic.slice(0, 70)], text: `I scored ${r.overall}/10 in a practice group discussion.` });
  });
  $('#streak-share').addEventListener('click', () => {
    const n = streakOf(practiceDays());
    shareCard({ kicker: `${firstOr('My')}${firstName() ? '’s' : ''} placement prep`, big: String(n), unit: n === 1 ? 'day streak' : 'day streak',
      lines: ['Practising every day for campus placements.'], text: `${n} days of placement practice in a row.` });
  });
  $('#mock-share').addEventListener('click', () => {
    const m = state.mock; if (!m?.done) return;
    const done = Object.entries(m.results).filter(([, v]) => v.pct != null);
    shareCard({ kicker: `${firstOr('My')}${firstName() ? '’s' : ''} mock placement day`, big: `${m.overall}%`, unit: 'overall',
      lines: [done.map(([k, v]) => `${MOCK_ROUNDS[k].short} ${v.pct}%`).join(' · ')], text: `I finished a full mock placement day: ${m.overall}% overall.` });
  });
}

// --------------------------------------------------------------- mock day --
const MOCK_ROUNDS = {
  aptitude: { label: 'Aptitude test', short: 'Aptitude', view: 'aptitude', what: '5 questions, 5 minutes' },
  coding: { label: 'Coding round', short: 'Coding', view: 'coding', what: 'Explain one problem out loud' },
  gd: { label: 'Group discussion', short: 'GD', view: 'gd', what: '3 minutes with three AI candidates' },
  interview: { label: 'Technical interview', short: 'Interview', view: 'interview', what: '2 questions from your own projects' },
  hr: { label: 'HR round', short: 'HR', view: 'hr', what: 'One classic HR question' },
};
const mockOrder = (withGD) => ['aptitude', 'coding', ...(withGD ? ['gd'] : []), 'interview', 'hr'];
function initMock() {
  $('#mock-gd').addEventListener('change', renderMock);
  $('#mock-start').addEventListener('click', startMock);
  $('#mock-again').addEventListener('click', () => { state.mock = null; save(); renderMock(); });
  $('#mock-next').addEventListener('click', mockNext);
  $('#mock-skip').addEventListener('click', () => {
    const m = state.mock;
    if (!m?.on) return;
    m.results[m.order[m.i]] ||= { pct: null };
    mockNext();
  });
  $('#mock-stop').addEventListener('click', () => {
    if (!confirm('End the mock day now? Rounds you finished still go on your report card.')) return;
    finishMock();
  });
  renderMockBar();
}
function renderMock() {
  const m = state.mock;
  const report = Boolean(m?.done);
  $('#mock-intro').hidden = report;
  $('#mock-report').hidden = !report;
  if (!report) {
    $('#mock-plan').replaceChildren(...mockOrder($('#mock-gd').checked).map((k, i) =>
      h('li', {}, h('span', { class: 'step-n' }, String(i + 1)), h('div', {}, h('b', {}, MOCK_ROUNDS[k].label), h('p', {}, MOCK_ROUNDS[k].what)))));
    $('#mock-start').firstChild.textContent = m?.on ? 'Back to your round ' : 'Start the mock day ';
    return;
  }
  setScore($('#mock-score'), m.overall, m.overall, (v) => `${v}%`);
  const scored = m.order.filter((k) => m.results[k]?.pct != null);
  const weakest = [...scored].sort((a, b) => m.results[a].pct - m.results[b].pct)[0];
  $('#mock-verdict').textContent = m.overall >= 70 ? 'Shortlist-ready for most campus drives.'
    : m.overall >= 55 ? 'Close. Fix your weakest round and you are there.'
    : 'Not yet. Practise your weakest round, then run another mock day.';
  $('#mock-sub').textContent = `${scored.length} of ${m.order.length} rounds scored${weakest ? `. Weakest: ${MOCK_ROUNDS[weakest].label}.` : '.'}`;
  $('#mock-parts').replaceChildren(...m.order.map((k) => {
    const v = m.results[k]?.pct;
    const fill = h('i');
    fill.style.setProperty('--w', `${v ?? 0}%`);
    return h('li', {}, h('span', {}, MOCK_ROUNDS[k].label), h('span', { class: 'bar', role: 'img', 'aria-label': v == null ? 'skipped' : `${v}%` }, fill), h('b', {}, v == null ? 'skip' : `${v}%`));
  }));
  $('#mock-note').textContent = 'The 70% and 55% marks are Saathi’s practice guide, not any company’s cut-off.';
}
function startMock() {
  if (state.mock?.on) return enterRound();
  if (!state.profile) { toast('Build your profile first: the interview and HR rounds use it'); return show('speak'); }
  state.mock = { on: true, order: mockOrder($('#mock-gd').checked), i: 0, results: {}, iv: { n: 0, sum: 0 }, at: Date.now() };
  save();
  enterRound();
}
function enterRound() {
  const m = state.mock;
  const k = m.order[m.i];
  renderMockBar();
  show(MOCK_ROUNDS[k].view);
  if (k === 'aptitude') { if (!apt.on) startApt({ section: 'mixed', n: 5 }); }
  if (k === 'coding') setProblem(randomOther(CODING, codeProb().id));
  if (k === 'hr') setHR(randomOther(HR, hrQ().id));
  if (k === 'gd') { $('#gd-len').value = '180'; if (!gd.on) { $('#gd-result').hidden = true; $('#gd-setup').hidden = false; } toast('Press “Start the GD” when you are ready'); }
  if (k === 'interview') { m.iv = { n: 0, sum: 0 }; save(); if (!state.interview.current) busy($('#iv-start'), () => turn()); }
}
function mockDone(round, pct) {
  const m = state.mock;
  if (!m?.on || m.order[m.i] !== round) return;
  m.results[round] = { pct: Math.round(pct) };
  save();
  renderMockBar();
  toast(m.i === m.order.length - 1 ? 'Last round done. See your report card.' : 'Round done. Next round when you are ready.');
}
function mockInterview(score) {
  const m = state.mock;
  if (!m?.on || m.order[m.i] !== 'interview') return;
  m.iv.n++; m.iv.sum += score;
  if (m.iv.n >= 2) mockDone('interview', (m.iv.sum / m.iv.n) * 10);
  else { save(); renderMockBar(); }
}
function mockNext() {
  const m = state.mock;
  if (!m?.on) return;
  if (m.order[m.i] === 'gd' && gd.on) endGD(false);
  if (m.order[m.i] === 'interview') stopHandsFree();
  m.i++;
  if (m.i >= m.order.length) return finishMock();
  save();
  enterRound();
}
function finishMock() {
  const m = state.mock;
  if (!m) return;
  m.on = false;
  const xs = Object.values(m.results).map((v) => v.pct).filter((v) => v != null);
  if (!xs.length) { state.mock = null; save(); renderMockBar(); toast('Mock day ended. No rounds were scored.'); return show('mock'); }
  m.overall = Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  m.done = Date.now();
  state.progress.mock.push({ at: m.done, score: m.overall });
  save();
  renderMockBar();
  show('mock');
}
function renderMockBar() {
  const m = state.mock;
  const bar = $('#mock-bar');
  bar.hidden = !m?.on;
  if (!m?.on) return;
  const k = m.order[m.i];
  const done = m.results[k]?.pct != null;
  const last = m.i === m.order.length - 1;
  $('#mock-step').textContent = `Round ${m.i + 1} of ${m.order.length}: ${MOCK_ROUNDS[k].label}${k === 'interview' && !done ? ` (${m.iv.n} of 2 answered)` : ` · ${MOCK_ROUNDS[k].what}`}`;
  $('#mock-dots').replaceChildren(...m.order.map((r, i) => h('li', { class: `${i < m.i || m.results[r]?.pct != null ? 'done' : ''}${i === m.i ? ' now' : ''}` })));
  const next = $('#mock-next');
  next.hidden = !done;
  next.firstChild.textContent = last ? 'See my report ' : 'Next round ';
  $('#mock-skip').hidden = done;
}

// ---------------------------------------------------- placement readiness --
const READY_TEXT = {
  start: 'Try at least 3 kinds of round to see how ready you are.',
  ready: 'Shortlist-ready for most campus drives.',
  close: 'Close. Lift your weakest area and you are there.',
  'not-yet': 'Not yet. Focus on your weakest area first.',
};
function renderReady() {
  const box = $('#ready');
  const r = readiness(state.progress);
  // The radar: six axes on one 0-100 scale, one series, every point labelled.
  const W = 400, H = 300, cx = W / 2, cy = H / 2 + 4, R = 102;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / r.areas.length; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  const poly = (vals) => vals.map((v, i) => pt(i, v).map((n) => n.toFixed(1)).join(',')).join(' ');
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'radar', role: 'img',
    'aria-label': `Readiness by area: ${r.areas.map((a) => `${a.label} ${a.value == null ? 'not tried' : `${a.value}%`}`).join(', ')}` });
  for (const ring of [0.25, 0.5, 0.75, 1]) svg.append(s('polygon', { class: `ring${ring === 1 ? ' outer' : ''}`, points: poly(r.areas.map(() => ring)) }));
  r.areas.forEach((a, i) => { const [x, y] = pt(i, 1); svg.append(s('line', { class: 'spoke', x1: cx, y1: cy, x2: x, y2: y })); });
  const shape = s('polygon', { class: 'shape', points: poly(r.areas.map((a) => (a.value ?? 0) / 100)) });
  svg.append(shape);
  r.areas.forEach((a, i) => {
    const [x, y] = pt(i, (a.value ?? 0) / 100);
    if (a.value != null) svg.append(s('circle', { class: 'dot', cx: x, cy: y, r: 4.5 }, s('title', {}, `${a.label}: ${a.value}% (last ${Math.min(5, a.attempts)} tries)`)));
    const [lx, ly] = pt(i, 1.2);
    const anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end';
    const t = s('text', { x: lx, y: ly - 3, 'text-anchor': anchor, class: 'lbl' }, a.short);
    const v = s('text', { x: lx, y: ly + 14, 'text-anchor': anchor, class: `val${a.value == null ? ' none' : ''}` }, a.value == null ? 'not tried' : `${a.value}%`);
    const link = s('a', { href: '#', class: 'axis' }, t, v);
    link.addEventListener('click', (e) => { e.preventDefault(); show(a.view); });
    svg.append(link);
  });
  const big = h('b', { class: 'ready-n' }, r.overall == null ? '–' : '0%');
  const w = r.weakest;
  box.replaceChildren(
    h('div', { class: 'ready-chart' }, svg),
    h('div', { class: 'ready-side' },
      h('h2', { class: 'h3' }, 'Placement readiness'),
      h('p', { class: 'ready-score' }, big, h('span', {}, r.overall == null ? '' : 'overall')),
      h('p', { class: 'ready-verdict' }, READY_TEXT[r.verdict]),
      h('p', { class: 'hint' }, `Average of your last 5 tries in each area. Based on ${r.tried} of ${r.total} areas.${r.untried.length && r.tried ? ` Not tried yet: ${r.untried.map((a) => a.short).join(', ')}.` : ''}`),
      w && r.tried >= 2 ? h('button', { class: 'btn primary', onclick: () => show(w.view) }, `Practise ${w.label.toLowerCase()} (${w.value}%)`, ' ', s('svg', { class: 'ic', 'aria-hidden': 'true' }, s('use', { href: '#i-arrow' })))
        : r.untried[0] ? h('button', { class: 'btn primary', onclick: () => show(r.untried[0].view) }, `Try ${r.untried[0].label.toLowerCase()}`) : null,
      h('p', { class: 'hint small' }, 'The 70% and 55% marks are Saathi’s practice guide, not any company’s cut-off.')));
  if (r.overall != null) countUp(big, r.overall, (v) => `${v}%`, 900);
  shape.classList.add('grow');
}

// --------------------------------------------------- interview analytics --
function renderIvStats() {
  const box = $('#iv-stats');
  const st = interviewStats(state.interview.history);
  box.hidden = st.n === 0;
  if (!st.n) return;
  const tile = (k, v, sub, cls = '') => h('div', { class: `stat ${cls}` }, h('small', {}, k), h('b', {}, v), sub ? h('span', {}, sub) : null);
  const change = st.change == null ? 'after 10 answers, the change shows here'
    : st.change > 0 ? `▲ ${st.change} on your 5 before` : st.change < 0 ? `▼ ${Math.abs(st.change)} on your 5 before` : 'same as your 5 before';
  // Score line: 0-10 on one axis, one series, a dot per answer.
  const narrow = innerWidth < 760, W = narrow ? 420 : 1000, H = narrow ? 200 : 230, L = 34, B = 26, T = 12, Rr = 12;
  const xs = st.series, n = xs.length;
  const x = (i) => (n === 1 ? (L + W - Rr) / 2 : L + (i * (W - L - Rr)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / 10);
  const chart = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', role: 'img', 'aria-label': `Scores of your last ${n} answers: ${xs.map((p) => p.score).join(', ')}` });
  for (const g of [0, 5, 10]) chart.append(s('line', { class: g ? 'grid' : 'base', x1: L, x2: W - Rr, y1: y(g), y2: y(g) }), s('text', { class: 'tick', x: L - 8, y: y(g) + 4, 'text-anchor': 'end' }, String(g)));
  chart.append(s('line', { class: 'bar7', x1: L, x2: W - Rr, y1: y(7), y2: y(7) }));
  if (n > 1) chart.append(s('polyline', { class: 'line', points: xs.map((p, i) => `${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ') }));
  xs.forEach((p, i) => chart.append(s('circle', { class: 'pt', cx: x(i), cy: y(p.score), r: 6 }, s('title', {}, `${p.score}/10${p.level ? `, level ${p.level}` : ''}${p.at ? `, ${day(p.at)}` : ''}`))));
  chart.append(s('text', { class: 'tick', x: L, y: H - 4 }, n > 1 ? 'older' : ''), s('text', { class: 'tick', x: W - Rr, y: H - 4, 'text-anchor': 'end' }, 'latest'));
  const sk = st.skills;
  const bar = (row) => { const f = h('i'); f.style.setProperty('--w', `${row.avg * 10}%`); return h('li', {}, h('span', {}, row.skill, h('small', {}, ` ${row.n} answer${row.n === 1 ? '' : 's'}`)), h('span', { class: 'bar', role: 'img', 'aria-label': `${row.avg} out of 10` }, f), h('b', {}, `${row.avg}`)); };
  const sp = st.speech;
  const arrow = (a, b, better) => (a == null || b == null ? null : `${a} → ${b}${a === b ? '' : (better(b, a) ? ' (better)' : ' (worse)')}`);
  box.replaceChildren(
    h('div', { class: 'iv-stats-head' }, h('h2', { class: 'h3' }, 'Your interview analytics'), h('span', { class: 'hint' }, `${st.n} answer${st.n === 1 ? '' : 's'}`)),
    h('div', { class: 'stats' },
      tile('Recent average', `${st.recent}/10`, change, st.change > 0 ? 'up' : st.change < 0 ? 'down' : ''),
      tile('Overall average', `${st.avg}/10`, `best answer ${st.best}/10`),
      tile('Highest level', `${st.topLevel} of 5`, ['', 'Warm-up', 'Basics', 'Placement-ready', 'Strong', 'Top product company'][st.topLevel] || '')),
    chart,
    h('p', { class: 'hint spark-key' }, 'Each dot is one answer. The dashed line is 7/10: score at or above it and the next question gets harder.'),
    sk.length ? h('div', { class: 'iv-skills' }, h('h3', { class: 'h4' }, sk.length > 1 ? 'Strongest to weakest topics' : 'Topics'), h('ul', { class: 'bars' }, sk.slice(0, 6).map(bar)),
      sk.length > 1 ? h('p', { class: 'hint' }, `Practise more on ${sk.at(-1).skill}: your lowest average.`) : null) : null,
    sp ? h('div', { class: 'iv-speech' }, h('h3', { class: 'h4' }, 'How you speak, early answers → recent answers'),
      h('ul', { class: 'plain' }, [
        sp.early.wpm && sp.late.wpm ? h('li', {}, h('b', {}, 'Pace: '), `${sp.early.wpm} → ${sp.late.wpm} words a minute (120 to 160 is comfortable to follow)`) : null,
        sp.early.fillersPer100 != null ? h('li', {}, h('b', {}, 'Filler words: '), `${arrow(sp.early.fillersPer100, sp.late.fillersPer100, (b, a) => b < a)} per 100 words`) : null,
        h('li', {}, h('b', {}, 'Answer length: '), `${arrow(sp.early.words, sp.late.words, (b, a) => Math.abs(b - 80) < Math.abs(a - 80))} words (60 to 120 suits most questions)`),
      ].filter(Boolean))) : null);
}

// ------------------------------------------------------------- chrome ------
function renderCalls() {
  $('#calls-count').textContent = state.calls.length;
  $('#calls').replaceChildren(...state.calls.map((c) =>
    h('li', {}, h('b', {}, c.what), ` · ${c.provider} · ${c.model} · ${c.at}`, c.receipt ? h('code', {}, ` receipt ${c.receipt}`) : null)));
  save();
}

function renderStatus() {
  $('#sponsors').replaceChildren(...status.sponsors.map((s) =>
    h('li', { class: `sp ${s.mode}`, title: s.role }, s.sponsor, h('small', {}, s.mode))));
  const live = status.sponsors.filter((s) => s.mode === 'live').length;
  const pill = $('#live-pill');
  pill.textContent = live ? `${live} AI service${live > 1 ? 's' : ''} live` : 'Offline demo mode';
  pill.classList.toggle('on', live > 0 && navigator.onLine);
  if (!navigator.onLine) pill.textContent = 'Offline: saved work only';
  $('#x-adaption').hidden = $('#x-adaption-consent-row').hidden = !status.adaption;
}

// Providers can go from live to failing (no credits, key refused); keep the panel honest.
let statusTimer;
function refreshStatus() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(async () => {
    try { status = await (await fetch('/api/status')).json(); renderStatus(); } catch { /* keep last */ }
  }, 300);
}

addEventListener('online', () => { refreshStatus(); toast('Back online'); });
addEventListener('offline', () => { renderStatus(); toast('You are offline. Your saved work is still here.'); });
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

async function init() {
  try { status = await api('/api/status'); } catch { /* offline: keep defaults */ }
  renderStatus();
  // The server checks each provider at startup; pick up its verdict once it is in.
  setTimeout(refreshStatus, 15_000);
  $('#voice-hint').textContent = status.voice.stt
    ? 'Voice by Gnani Prisma: Indian languages, auto-detected.'
    : SR ? 'Using your browser’s speech engine (add a Gnani key on the server for Indic voice).' : 'Type your intro below. Voice needs Chrome/Edge or a Gnani key.';
  initSpeak(); initFit(); initAptitude(); initCoding(); initInterview(); initHR(); initGD(); initTeam(); initExport(); initOutreach(); initCell(); initShare(); initMock(); initHome(); renderCalls(); renderNav(currentView);
}
init();
