// Placement readiness and interview analytics, computed from practice history
// that Saathi already keeps in the browser. Pure functions, no dependencies:
// the app draws them, the tests check them.

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x) => (x == null ? null : Math.round(x));

// Each area is the average of the last 5 attempts, on a 0-100 scale.
export const AREAS = [
  { key: 'aptitude', label: 'Aptitude', view: 'aptitude', from: (p) => p.apt, scale: 1 },
  { key: 'coding', label: 'Coding', view: 'coding', from: (p) => p.coding, scale: 10 },
  { key: 'gd', label: 'Group discussion', short: 'GD', view: 'gd', from: (p) => p.gds, scale: 10 },
  { key: 'interview', label: 'Interview', view: 'interview', from: (p) => p.scores, scale: 10 },
  { key: 'hr', label: 'HR round', short: 'HR', view: 'hr', from: (p) => p.hr, scale: 10 },
  { key: 'fit', label: 'Job fit', view: 'fit', from: (p) => p.fits, scale: 1 },
];

export function readiness(progress = {}) {
  const areas = AREAS.map((a) => {
    const xs = (a.from(progress) || []).slice(-5).map((x) => Number(x.score)).filter(Number.isFinite);
    const v = mean(xs);
    return { key: a.key, label: a.label, short: a.short || a.label, view: a.view, value: v == null ? null : Math.min(100, Math.max(0, Math.round(v * a.scale))), attempts: (a.from(progress) || []).length };
  });
  const tried = areas.filter((a) => a.value != null);
  const overall = round(mean(tried.map((a) => a.value)));
  const weakest = [...tried].sort((a, b) => a.value - b.value)[0] || null;
  const untried = areas.filter((a) => a.value == null);
  // The verdict uses the same practice guide as the mock day (70 / 55), and
  // only once at least half the areas have been tried.
  const verdict = tried.length < 3 ? 'start'
    : overall >= 70 ? 'ready' : overall >= 55 ? 'close' : 'not-yet';
  return { areas, overall, tried: tried.length, total: areas.length, weakest, untried, verdict };
}

// Interview analytics from the answer history.
export function interviewStats(history = []) {
  const h = history.filter((t) => Number.isFinite(Number(t.score)));
  const n = h.length;
  if (!n) return { n: 0 };
  const scores = h.map((t) => Number(t.score));
  const last = scores.slice(-5), prev = scores.slice(-10, -5);
  const recent = mean(last), before = mean(prev);
  // Skills: only answers that recorded which skill the question was about.
  const by = {};
  for (const t of h) if (t.skill) (by[t.skill] ||= []).push(Number(t.score));
  const skills = Object.entries(by).map(([skill, xs]) => ({ skill, avg: Math.round(mean(xs) * 10) / 10, n: xs.length }))
    .sort((a, b) => b.avg - a.avg || b.n - a.n);
  // Speaking: compare the first half of spoken answers with the second half.
  const spoken = h.filter((t) => t.coach && t.coach.words > 0);
  const half = (xs) => {
    const wpm = xs.map((t) => t.coach.wpm).filter((x) => x > 0);
    const words = xs.reduce((a, t) => a + t.coach.words, 0);
    const fill = xs.reduce((a, t) => a + (t.coach.fillers || 0), 0);
    return { wpm: round(mean(wpm)), fillersPer100: words ? Math.round((fill / words) * 1000) / 10 : null, words: round(mean(xs.map((t) => t.coach.words))) };
  };
  const mid = Math.floor(spoken.length / 2);
  const speech = spoken.length >= 2 ? { early: half(spoken.slice(0, mid)), late: half(spoken.slice(mid)), answers: spoken.length } : null;
  return {
    n,
    avg: Math.round(mean(scores) * 10) / 10,
    recent: Math.round(recent * 10) / 10,
    change: before == null ? null : Math.round((recent - before) * 10) / 10,
    best: Math.max(...scores),
    topLevel: Math.max(...h.map((t) => Number(t.difficulty) || 0)),
    series: h.slice(-20).map((t) => ({ at: t.at, score: Number(t.score), level: Number(t.difficulty) || null })),
    skills,
    speech,
  };
}
