// Pure helpers (no DOM), shared by the app and the unit tests:
// the speaking coach, the daily streak and the placement tracks.

// ------------------------------------------------------------ speaking coach --
// Fillers a transcript can catch. Speech-to-text often cleans some of them out,
// so the count is a floor, and the UI says so.
const FILLERS = [
  'um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'like', 'basically', 'actually', 'literally', 'obviously',
  'you know', 'i mean', 'sort of', 'kind of', 'so yeah',
  'matlab', 'yaani', 'accha', 'acha', 'haina',
  'मतलब', 'यानी', 'अच्छा', 'है ना', 'बेसिकली', 'एक्चुअली',
];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// \b does not work for Indic scripts, so a word edge is "start, space or punctuation".
const fillerRe = (f) => new RegExp(`(^|[\\s,.;:!?"'()।])${escapeRe(f)}(?=$|[\\s,.;:!?"'()।])`, 'giu');

export function speechStats(text, seconds = 0) {
  const clean = String(text || '').trim();
  const words = clean ? clean.split(/\s+/).length : 0;
  const fillers = [];
  for (const f of FILLERS) {
    const n = (clean.match(fillerRe(f)) || []).length;
    if (n) fillers.push({ word: f, n });
  }
  fillers.sort((a, b) => b.n - a.n);
  const fillerCount = fillers.reduce((n, f) => n + f.n, 0);
  const secs = seconds > 2 ? Math.round(seconds) : 0;
  const wpm = secs ? Math.round((words / secs) * 60) : null;

  const tips = [];
  let pace = 'unknown';
  if (wpm != null) {
    pace = wpm < 100 ? 'slow' : wpm > 170 ? 'fast' : 'good';
    if (pace === 'slow') tips.push('You spoke slowly. Plan your three points before you start, then keep moving.');
    if (pace === 'fast') tips.push('You spoke fast. Pause for a breath after each point so the panel can follow.');
  }
  const per100 = words ? (fillerCount / words) * 100 : 0;
  if (fillerCount >= 2 && per100 >= 3) tips.push(`Swap "${fillers[0].word}" for a short silent pause. Silence sounds more confident than a filler.`);
  let length = 'good';
  if (words < 40) { length = 'short'; tips.push('Short answer. Add one example: the situation, what you did, and the result.'); }
  else if (words > 220) { length = 'long'; tips.push('Long answer. Lead with the result, then give only the detail that proves it.'); }
  if (!tips.length) tips.push('Good delivery. Keep this pace and length.');
  return { words, seconds: secs, wpm, pace, fillers, fillerCount, length, tips };
}

// ------------------------------------------------------------------- streak --
// Days are local calendar dates, YYYY-MM-DD.
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};

// Consecutive practice days ending today, or ending yesterday if today is not done yet.
export function streakOf(days, today = dayKey()) {
  const has = (k) => Boolean(days?.[k]);
  let k = has(today) ? today : shift(today, -1);
  let n = 0;
  while (has(k)) { n++; k = shift(k, -1); }
  return n;
}
export function bestStreak(days) {
  const keys = Object.keys(days || {}).sort();
  let best = 0, run = 0, prev = '';
  for (const k of keys) { run = prev && shift(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}
// The last 7 days, oldest first, for the week strip.
export const lastWeek = (today = dayKey()) => Array.from({ length: 7 }, (_, i) => shift(today, i - 6));

// --------------------------------------------------------- placement tracks --
// General patterns of Indian campus placement rounds. Each round names the
// Saathi tool that practises it.
export const TRACKS = {
  service: {
    name: 'Mass recruiter',
    blurb: 'Large IT services firms that hire hundreds from a campus.',
    rounds: [
      { id: 'apt', round: 'Online aptitude test', tests: 'Quant, logical reasoning and verbal ability, against the clock.', tool: 'aptitude' },
      { id: 'code', round: 'Basic coding section', tests: 'One or two easy programming questions in some drives.', tool: null },
      { id: 'gd', round: 'Group discussion', tests: 'Used by some recruiters to shortlist before interviews.', tool: 'gd' },
      { id: 'tech', round: 'Technical interview', tests: 'Your projects, one language in depth, OOP, DBMS basics.', tool: 'interview' },
      { id: 'hr', round: 'HR interview', tests: 'Communication, relocation and shift flexibility, why this company.', tool: 'interview' },
    ],
  },
  product: {
    name: 'Product company',
    blurb: 'Companies that build their own software products.',
    rounds: [
      { id: 'resume', round: 'Resume shortlist', tests: 'Projects with real results, matched to the role.', tool: 'fit' },
      { id: 'oa', round: 'Online coding test', tests: 'Data structures and algorithms problems, usually timed.', tool: null },
      { id: 'tech1', round: 'Technical interviews (often 2 to 3)', tests: 'Problem solving out loud, CS fundamentals, your projects.', tool: 'interview' },
      { id: 'hm', round: 'Hiring manager and HR', tests: 'Ownership, teamwork stories, why you want this team.', tool: 'interview' },
    ],
  },
  startup: {
    name: 'Startup',
    blurb: 'Small teams that hire for what you can ship.',
    rounds: [
      { id: 'proof', round: 'Profile and proof-of-work', tests: 'GitHub, live projects and portfolio links.', tool: 'export' },
      { id: 'task', round: 'Take-home or live build task', tests: 'Building something small, end to end, in a day or two.', tool: 'team' },
      { id: 'founder', round: 'Founder conversation', tests: 'Why startups, how you learn fast, culture fit.', tool: 'interview' },
    ],
  },
  psu: {
    name: 'Government / PSU',
    blurb: 'Public sector units and government technical posts.',
    rounds: [
      { id: 'exam', round: 'Written exam or GATE score', tests: 'Many PSUs shortlist on GATE; others hold their own written test with aptitude.', tool: 'aptitude' },
      { id: 'gd', round: 'Group discussion', tests: 'Common in PSU selection: current affairs and social topics.', tool: 'gd' },
      { id: 'pi', round: 'Personal interview', tests: 'Core subjects from your branch, your final-year project, awareness.', tool: 'interview' },
    ],
  },
};

export function daysUntil(dateKey, today = dayKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) return null;
  const [a, b] = [dateKey, today].map((k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  return Math.round((a - b) / 86_400_000);
}
