import { startRecording } from './recorder.js';
import { renderSkillGraph } from './graph.js';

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
  // Progress over time: kept when an interview restarts.
  progress: { scores: [], fits: [], skills: [], gds: [] },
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
let currentView = 'speak';
const leaveHooks = [];
function show(view) {
  if (view !== currentView) leaveHooks.forEach((f) => f(view));
  currentView = view;
  renderNav(view);
  document.querySelectorAll('.view').forEach((s) => (s.hidden = s.id !== `view-${view}`));
  if (view === 'profile') renderProfile();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
    const r = await startRecording({ maxSeconds, silenceMs, onLevel, onAutoStop: (p) => resolveWav(p) });
    const done = wavP.then(async (wav) => {
      const res = await fetch(`/api/voice/stt?lang=${encodeURIComponent(lang)}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not transcribe');
      state.calls.unshift({ at: new Date().toLocaleTimeString(), what: label, provider: j.provider, model: j.model, receipt: '' });
      renderCalls();
      return (j.transcript || '').trim();
    });
    return { stop: () => resolveWav(r.stop()), done, engine: 'gnani' };
  }
  if (!SR) throw Object.assign(new Error('Voice needs Chrome/Edge or a Gnani key on the server. You can type instead.'), { name: 'NoVoice' });
  const sr = new SR();
  sr.lang = srLang(lang);
  sr.continuous = !silenceMs; // hands-free: let the engine end on a pause
  sr.interimResults = false;
  const parts = [];
  const done = new Promise((resolve, reject) => {
    sr.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) parts.push(e.results[i][0].transcript); };
    sr.onend = () => { clearTimeout(cap); resolve(parts.join(' ').trim()); };
    sr.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') reject(new Error(`Mic: ${e.error}`)); };
  });
  const cap = setTimeout(() => sr.stop(), maxSeconds * 1000);
  sr.start();
  return { stop: () => sr.stop(), done, engine: 'browser' };
}

const micError = (e) => (e.name === 'NotAllowedError' ? 'Microphone permission was denied' : e.name === 'NoVoice' ? e.message : e.message || 'Could not start the microphone');

// Toggles recording on `button`; appends recognised text to `textarea`.
function wireMic(button, textarea, getLang = () => state.lang) {
  let session = null;
  const label = button.querySelector('.mic-label');
  const idle = label.textContent;
  const isStage = button.id === 'mic';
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
      p.finally(() => { setOn(false); session = null; }).catch(() => {});
      const text = await p;
      if (text) {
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

  $('#build').addEventListener('click', (e) => busy(e.target, async () => {
    try {
      const r = await api('/api/profile', { transcript: ta.value }, 'build profile');
      state.profile = r.profile;
      state.progress.skills.push({ at: Date.now(), count: fullProfile().skills.length });
      state.progress.skills = state.progress.skills.slice(-100);
      save();
      const red = Object.entries(r.redacted || {}).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ');
      if (red) toast(`Removed ${red} before calling the AI`);
      show('profile');
    } catch (err) { toast(err.message); }
  }));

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
    tile('Job fit', pr.fits.map((p) => ({ at: p.at, v: p.score })), 100, (v) => `${v}%`, 'Job check', 'Check your fit for a job to track it.', 'fit'),
    tile('Skills with evidence', pr.skills.map((p) => ({ at: p.at, v: p.count })), Math.max(10, ...pr.skills.map((p) => p.count)), (v) => String(v), 'Profile update', 'Rebuild your profile after you learn something new.', null),
  );
  const rows = [
    ...pr.scores.map((p) => [p.at, 'Interview answer', `${p.score}/10 at level ${p.difficulty}`]),
    ...pr.gds.map((p) => [p.at, 'Group discussion', `${p.score}/10`]),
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
  const sc = $('#fit-score');
  sc.querySelector('span').textContent = `${f.score}%`;
  sc.className = `score ${f.score >= 70 ? 'good' : f.score >= 40 ? 'mid' : 'low'}`;
  sc.style.setProperty('--p', f.score);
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
  try { text = await hf.done; } catch (e) { toast(e.message); }
  finally { clearInterval(tick); timer.hidden = true; mic.classList.remove('on'); label.textContent = 'Answer by voice'; hf = null; }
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
      iv.history.push({ q: iv.current.text, a: answer, score: r.grade.score, difficulty: iv.difficulty, feedback: r.grade.feedback, lang: ivLang(), at });
      state.progress.scores.push({ at, score: r.grade.score, difficulty: iv.difficulty });
      state.progress.scores = state.progress.scores.slice(-200);
      showGrade(r.grade, r.difficulty - iv.difficulty);
    }
    iv.difficulty = r.difficulty;
    iv.current = r.question;
    $('#iv-answer').value = '';
    save();
    renderInterview();
    if (r.question.lang && r.question.lang !== ivLang()) toast('AI is offline, so this question is in English');
    if (state.handsFree) handsFreeCycle();
    else if (!saveData()) speak(r.question.text, r.question.lang || ivLang());
  } catch (err) { toast(err.message); }
}
function showGrade(g, delta) {
  const box = $('#iv-grade');
  box.hidden = false;
  box.replaceChildren(...[
    h('div', { class: 'grade-top' }, h('strong', {}, `${g.score}/10`), h('span', {}, delta > 0 ? 'Next one: harder' : delta < 0 ? 'Next one: easier' : 'Next one: same level')),
    h('p', {}, g.feedback),
    g.strengths.length ? h('p', { class: 'ok' }, 'Strong: ', g.strengths.join(' · ')) : null,
    g.improve.length ? h('ul', {}, g.improve.map((x) => h('li', {}, x))) : null,
  ].filter(Boolean));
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
  const sc = $('#gd-score');
  sc.querySelector('span').textContent = String(r.overall);
  sc.className = `score ${r.overall >= 7 ? 'good' : r.overall >= 4 ? 'mid' : 'low'}`;
  sc.style.setProperty('--p', Math.round(r.overall * 10));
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
  initSpeak(); initFit(); initInterview(); initGD(); initTeam(); initExport(); renderCalls(); renderNav(currentView);
}
init();
