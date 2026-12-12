import { startRecording } from './recorder.js';
import { renderSkillGraph } from './graph.js';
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
    const k = Math.min(1, (t - t0) / ms);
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
  // Progress over time: kept when an interview restarts.
  progress: { scores: [], fits: [], skills: [], gds: [], apt: [] },
});
let state = (() => {
  try {
    const s = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) };
    s.progress = { ...fresh().progress, ...s.progress };
    return s;
  } catch { return fresh(); }
})();
const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); renderNav(currentView); };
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
    tile('Job fit', pr.fits.map((p) => ({ at: p.at, v: p.score })), 100, (v) => `${v}%`, 'Job check', 'Check your fit for a job to track it.', 'fit'),
    tile('Skills with evidence', pr.skills.map((p) => ({ at: p.at, v: p.count })), Math.max(10, ...pr.skills.map((p) => p.count)), (v) => String(v), 'Profile update', 'Rebuild your profile after you learn something new.', null),
  );
  const rows = [
    ...pr.scores.map((p) => [p.at, 'Interview answer', `${p.score}/10 at level ${p.difficulty}`]),
    ...pr.gds.map((p) => [p.at, 'Group discussion', `${p.score}/10`]),
    ...pr.apt.map((p) => [p.at, 'Aptitude test', `${p.score}%`]),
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
        coach: { words: coach.words, wpm: coach.wpm, fillers: coach.fillerCount } });
      state.progress.scores.push({ at, score: r.grade.score, difficulty: iv.difficulty });
      state.progress.scores = state.progress.scores.slice(-200);
      showGrade(r.grade, r.difficulty - iv.difficulty, coach);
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
  $('#x-adaption').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const hist = state.interview.history;
    if (hist.length < 2) return toast('Answer at least two interview questions first');
    try {
      const r = await api('/api/adaption/dataset', { history: hist });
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
  return ['Keep your streak going with today’s question, then sharpen your weakest round.', 'Take another aptitude test', 'aptitude'];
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
  renderStreak();
  renderTrack();
  renderTools();
}

// ---- today's question
async function loadDaily() {
  try { daily = await api(`/api/daily?day=${dayKey()}`); } catch { daily = null; }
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
  box.replaceChildren(head(SECTION_NAMES[q.section]), h('p', { class: 'daily-q' }, q.q), opts,
    done ? h('div', { class: 'daily-res arrive' },
      h('p', { class: done.correct ? 'ok' : 'no' }, done.correct ? 'Correct.' : `Not quite. The answer is ${'ABCD'[done.answer]}.`),
      h('p', {}, done.explain),
      h('p', { class: 'hint' }, 'A new question every day. Come back tomorrow to keep your streak.')) : null);
}
async function answerDaily(q, choice) {
  document.querySelectorAll('#daily .opt').forEach((b) => (b.disabled = true));
  try {
    const r = await api('/api/aptitude/grade', { answers: [{ id: q.id, choice }] });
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
  for (const p of [...pr.scores, ...pr.gds, ...pr.apt]) days[dayKey(new Date(p.at))] = true;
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
  const tools = [
    ['aptitude', 'Aptitude test', 'Quant, logical and verbal, against the clock.', pr.apt.length ? `Last: ${pr.apt.at(-1).score}%` : 'Not tried yet'],
    ['gd', 'Group discussion', 'Three AI candidates, scored like a GD panel.', pr.gds.length ? `Last: ${pr.gds.at(-1).score}/10` : 'Not tried yet'],
    ['interview', 'Interview', 'Adapts to your answers, in your language.', pr.scores.length ? `Recent average: ${avg(pr.scores)}/10` : 'Not tried yet'],
    ['fit', 'Job fit', 'Your match for a real job description.', pr.fits.length ? `Last: ${pr.fits.at(-1).score}%` : 'Not tried yet'],
  ];
  $('#tools').replaceChildren(...tools.map(([to, name, desc, stat]) =>
    h('li', {}, h('button', { class: 'tool', onclick: () => show(to) },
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
async function startApt() {
  const section = document.querySelector('input[name=apt-sec]:checked').value;
  const n = Number($('#apt-n').value);
  let test;
  try { test = await api(`/api/aptitude/test?section=${section}&n=${n}`); } catch (e) { return toast(e.message); }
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
    const r = await api('/api/aptitude/grade', { answers: apt.qs.map((q, i) => ({ id: q.id, choice: apt.choice[i], ms: apt.ms[i] })) });
    const at = Date.now();
    state.apt = { at, section: apt.section, seconds: Math.round((at - apt.started) / 1000), result: r };
    state.progress.apt.push({ at, score: r.percent });
    state.progress.apt = state.progress.apt.slice(-100);
    save();
    renderAptResult(state.apt, true);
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
  $('#x-adaption').hidden = !status.adaption;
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
  initSpeak(); initFit(); initAptitude(); initInterview(); initGD(); initTeam(); initExport(); initHome(); renderCalls(); renderNav(currentView);
}
init();
