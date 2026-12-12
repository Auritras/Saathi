import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactPII } from '../lib/security.js';
import { extractSkills, canonicalSkill } from '../lib/skills.js';
import { offlineProfile, sanitizeProfile, atsScore, nextDifficulty, offlineGrade, buildProfile, interviewTurn } from '../lib/career.js';
import { matchTeam } from '../lib/team.js';
import { interviewRows, validDatasetId } from '../lib/adaption.js';
import { gdMetrics, gdTurn, gdScore, TOPICS } from '../lib/gd.js';
import { resourcesFor } from '../lib/resources.js';
import { parseJSONReply, replyText } from '../lib/llm.js';
import { BANK, makeTest, gradeTest, dailyQuestion } from '../lib/aptitude.js';
import { speechStats, streakOf, bestStreak, daysUntil, TRACKS } from '../public/coach.js';
import { languageRule, pickLang, jobFit } from '../lib/career.js';

// Force offline mode for deterministic tests.
for (const k of ['PRUNE_API_KEY', 'GNANI_API_KEY', 'ADAPTION_API_KEY', 'ADAPTATION_API_KEY']) delete process.env[k];

const INTRO =
  'My name is Priya Das. I am a third year B.Tech student at NIT Rourkela. ' +
  'I built a crop price prediction app with Python and React that 2,000 farmers used. ' +
  'I also know Docker and I love public speaking. I want to become an ML engineer. ' +
  'Call me on 9876543210 or mail priya@example.com.';

test('redacts email, phone, aadhaar, PAN', () => {
  const { text, found } = redactPII('a@b.co 9876543210 1234 5678 9012 ABCDE1234F');
  assert.equal(text, '[EMAIL] [PHONE] [AADHAAR] [PAN]');
  assert.deepEqual(found, { EMAIL: 1, AADHAAR: 1, PHONE: 1, PAN: 1 });
});

test('extracts and canonicalises skills without false positives', () => {
  const names = extractSkills('I use ReactJS, node.js and C++. Going to the market.').map((s) => s.name);
  assert.ok(names.includes('React') && names.includes('Node.js') && names.includes('C++'));
  assert.ok(!names.includes('Go'));
  assert.equal(canonicalSkill('reactjs').name, 'React');
});

test('offline profile finds name, skills, project and goal', () => {
  const p = sanitizeProfile(offlineProfile(redactPII(INTRO).text));
  assert.equal(p.name, 'Priya Das');
  const skills = p.skills.map((s) => s.name);
  for (const s of ['Python', 'React', 'Docker', 'Public Speaking']) assert.ok(skills.includes(s), s);
  assert.equal(p.skills.find((s) => s.name === 'Python').level, 3);
  assert.ok(p.projects[0].description.includes('crop'));
  assert.match(p.goals, /ML engineer/);
});

test('buildProfile never sends PII and works offline', async () => {
  const r = await buildProfile(INTRO);
  assert.equal(r.provider, 'offline');
  assert.deepEqual(r.redacted, { EMAIL: 1, PHONE: 1 });
  assert.ok(!JSON.stringify(r.profile).includes('9876543210'));
});

test('ATS score rewards coverage and project evidence', () => {
  const p = sanitizeProfile(offlineProfile(INTRO));
  const a = atsScore(p, 'We need Python, React and Kubernetes experience.');
  assert.deepEqual(a.matched, ['Python', 'React']);
  assert.deepEqual(a.missing, ['Kubernetes']);
  assert.equal(a.score, 75); // 0.75 * 2/3 + 0.25 * 2/2
});

test('difficulty adapts to answers', () => {
  assert.equal(nextDifficulty(3, 8), 4);
  assert.equal(nextDifficulty(3, 3), 2);
  assert.equal(nextDifficulty(5, 9), 5);
  assert.equal(nextDifficulty(1, 0), 1);
  assert.ok(offlineGrade('q', 'ok', 'Python').score <= 4);
  const long = 'I used Python because the data was messy. For example we cleaned 10,000 rows and the result was 30% faster. '.repeat(3);
  assert.ok(offlineGrade('q', long, 'Python').score >= 7);
});

test('interview turn grades, adapts and asks a new question', async () => {
  const profile = offlineProfile(INTRO);
  const first = await interviewTurn({ profile, history: [], difficulty: 2 });
  assert.equal(first.grade, null);
  assert.ok(first.question.text.length > 10);
  const long = 'I used Python because the data was messy. For example we cleaned 10,000 rows and the result was 30% faster. '.repeat(3);
  const second = await interviewTurn({ profile, history: [], difficulty: 2, question: first.question.text, questionSkill: first.question.skill, answer: long });
  assert.ok(second.grade.score >= 7);
  assert.equal(second.difficulty, 3);
  assert.notEqual(second.question.text, first.question.text);
});

test('team matcher prefers complementary skills', async () => {
  const profile = { name: 'Priya', skills: [{ name: 'Python' }, { name: 'React' }] };
  const r = await matchTeam({ profile, idea: 'Odia language AI tools', consent: false });
  assert.equal(r.matches.length, 3);
  assert.ok(r.matches.every((m) => m.demo));
  assert.ok(r.charter.roles.length >= 2);
  assert.ok(r.charter.channels.length >= 3);
});

test('Adaption rows are redacted on the server and ids are validated', () => {
  const rows = interviewRows([
    { q: 'Tell me about a project.', a: 'Mail me at a.b@example.com or call 9876543210', score: 7, difficulty: 2 },
    { q: '', a: 'no question, dropped' },
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]), ['instruction', 'output', 'context']);
  assert.ok(!rows[0].output.includes('example.com') && !rows[0].output.includes('9876543210'));
  assert.ok(validDatasetId('d4c7b003-31d2-4848-bf3d-47b92f70cbc5'));
  assert.ok(!validDatasetId('../../etc') && !validDatasetId(42));
});

test('interview language: only known languages, rule names the language', () => {
  assert.equal(pickLang('hi-IN'), 'hi-IN');
  assert.equal(pickLang('or-IN'), 'en-IN'); // Odia not supported by Gnani yet
  assert.equal(pickLang('__proto__'), 'en-IN');
  assert.equal(languageRule('en-IN'), '');
  assert.match(languageRule('ta-IN'), /Tamil/);
});

test('GD metrics reward a fair share, opening and summing up', () => {
  const t = [
    { who: 'you', text: 'Let me open. For example, 3 of my seniors were hired from hackathons.' },
    { who: 'ananya', text: 'Good point, but degrees still matter for mass recruiters and government roles in India.' },
    { who: 'rohan', text: 'I disagree with both of you on this, honestly, fundamentals matter a lot.' },
    { who: 'meera', text: 'Maybe both are true: the degree shortlists and projects select.' },
    { who: 'you', text: 'I agree with Meera. To sum up, do both.' },
  ];
  const m = gdMetrics(t);
  assert.equal(m.opened, true);
  assert.equal(m.turns, 2);
  assert.equal(m.summary, 10);
  assert.ok(m.share > 20 && m.share < 45);
  assert.ok(m.listening >= 6);
  const silent = gdMetrics(t.filter((x) => x.who !== 'you'));
  assert.equal(silent.turns, 0);
  assert.equal(silent.participation <= 2, true);
});

test('GD runs offline: AI turns reply to the student, scoring needs the student to speak', async () => {
  const r = await gdTurn({ topic: TOPICS[0], transcript: [{ who: 'you', text: 'I think AI helps teachers.' }], userName: 'Priya' });
  assert.equal(r.provider, 'offline');
  assert.match(r.turns[0].text, /Priya/);
  const none = await gdScore({ topic: TOPICS[0], transcript: [{ who: 'rohan', text: 'Hello there everyone.' }] });
  assert.ok(none.error);
  const s = await gdScore({ topic: TOPICS[0], transcript: [{ who: 'you', text: 'To sum up, for example AI tutors at night help.' }] });
  assert.ok(s.overall > 0 && s.overall <= 10);
  await assert.rejects(() => gdTurn({ topic: 'x', transcript: [] }));
});

test('learning plan links are checked sources only, in the student language', async () => {
  const r = resourcesFor('Docker', 'hi-IN');
  assert.ok(r.every((x) => /^https:\/\/(roadmap\.sh|www\.youtube\.com|nptel\.ac\.in)\//.test(x.url)));
  assert.ok(r.some((x) => x.url === 'https://roadmap.sh/docker'));
  assert.match(r.find((x) => x.url.includes('youtube')).url, /Hindi/);
  assert.equal(resourcesFor('Underwater Basket Weaving').some((x) => x.url.includes('roadmap.sh')), false);
  const fit = await jobFit(offlineProfile(INTRO), 'We are hiring a backend intern who knows Docker, Kubernetes and SQL for our team in Bhubaneswar.', 'en-IN');
  assert.ok(fit.gapPlan.length && fit.gapPlan.every((g, i) => g.week === i + 1 && g.resources.length));
});

test('model replies: JSON with trailing junk, think blocks and braces in strings still parse', () => {
  const junk = '{"turns":[{"speaker":"Ananya","text":"मैं {सहमत} हूँ \\"quote\\""}]},"next":{"topic":"x"';
  assert.equal(parseJSONReply(junk).turns[0].speaker, 'Ananya');
  assert.equal(parseJSONReply('<think>{"no":1}</think> Sure: {"ok":true}').ok, true);
  assert.equal(parseJSONReply('no json here'), null);
});

test('aptitude bank: every question is well formed, tests hide answers, grading is right', () => {
  const ids = new Set();
  for (const q of BANK) {
    assert.ok(!ids.has(q.id), 'duplicate id ' + q.id); ids.add(q.id);
    assert.ok(q.options.length >= 3 && q.answer >= 0 && q.answer < q.options.length, q.id);
    assert.equal(new Set(q.options).size, q.options.length, 'duplicate option in ' + q.id);
    assert.ok(q.explain.length > 10, q.id);
  }
  const mixed = makeTest('mixed', 9);
  assert.equal(mixed.questions.length, 9);
  assert.deepEqual(new Set(mixed.questions.map((q) => q.section)), new Set(['quant', 'logical', 'verbal']));
  assert.ok(mixed.questions.every((q) => !('answer' in q) && !('explain' in q)));
  assert.ok(makeTest('verbal', 5).questions.every((q) => q.section === 'verbal'));
  const byId = new Map(BANK.map((q) => [q.id, q]));
  const answers = mixed.questions.map((q, i) => ({ id: q.id, choice: i < 4 ? byId.get(q.id).answer : -1 }));
  const r = gradeTest({ answers });
  assert.equal(r.right, 4); assert.equal(r.total, 9); assert.equal(r.percent, 44);
  assert.equal(Object.values(r.bySection).reduce((n, s) => n + s.total, 0), 9);
  assert.throws(() => gradeTest({ answers: [{ id: 'nope', choice: 1 }] }));
});

test('aptitude answers check out arithmetically', () => {
  const ans = (id) => { const q = BANK.find((x) => x.id === id); return q.options[q.answer]; };
  assert.equal(ans('q1'), `${(150 / 15) * 3.6} km/h`);
  assert.equal(ans('q4'), `${36 / 5} days`);
  assert.equal(ans('q10'), `₹${(10000 * 1.1 * 1.1).toLocaleString('en-IN')}`);
  assert.equal(new Date(2025, 11, 1).getDay(), 1); // 1 Dec 2025 was a Monday
  assert.equal(ans('l6'), ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(2025, 11, 25).getDay()]);
});

test('daily question is stable for a day and changes the next day', () => {
  assert.equal(dailyQuestion('2026-12-12').question.id, dailyQuestion('2026-12-12').question.id);
  assert.notEqual(dailyQuestion('2026-12-12').question.id, dailyQuestion('2026-12-13').question.id);
  assert.ok(!('answer' in dailyQuestion('2026-12-12').question));
});

test('speaking coach: pace, fillers (English and Hindi) and length', () => {
  const text = 'Um so basically I built an app, like, for farmers. मतलब it sends alerts. ' + 'We tested it with real users in Cuttack. '.repeat(6);
  const c = speechStats(text, 18);
  assert.equal(c.wpm, Math.round((c.words / 18) * 60));
  assert.equal(c.pace, 'fast');
  const found = Object.fromEntries(c.fillers.map((f) => [f.word, f.n]));
  assert.equal(found.um, 1); assert.equal(found.basically, 1); assert.equal(found.like, 1); assert.equal(found['मतलब'], 1);
  assert.equal(speechStats('I like apples', 0).wpm, null);
  assert.equal(speechStats('short answer here').length, 'short');
  assert.equal(speechStats('unlikely umbrella').fillerCount, 0);
});

test('streaks count consecutive days and survive an unfinished today', () => {
  const days = { '2026-12-09': 1, '2026-12-10': 1, '2026-12-11': 1 };
  assert.equal(streakOf(days, '2026-12-11'), 3);
  assert.equal(streakOf(days, '2026-12-12'), 3); // today not done yet
  assert.equal(streakOf(days, '2026-12-13'), 0);
  assert.equal(streakOf({ '2026-12-31': 1, '2027-01-01': 1 }, '2027-01-01'), 2);
  assert.equal(bestStreak({ ...days, '2026-12-01': 1 }), 3);
  assert.equal(daysUntil('2026-12-20', '2026-12-12'), 8);
  assert.equal(daysUntil('bad', '2026-12-12'), null);
  for (const t of Object.values(TRACKS)) assert.ok(t.rounds.length >= 3 && t.rounds.every((r) => r.round && r.tests));
});

test('provider replies: OpenAI and Gemini (via Prune) shapes both read, thinking skipped', () => {
  assert.equal(replyText({ choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.equal(replyText({ candidates: [{ content: { parts: [{ text: 'plan…', thought: true }, { text: '{"a":' }, { text: '2}' }] } }] }), '{"a":2}');
  assert.equal(replyText({}), null);
});

test('coding bank and offline grading reward the right idea, complexity and edge cases', async () => {
  const { CODING, HR } = await import('../public/practice-bank.js');
  const { offlineCoding } = await import('../lib/practice.js');
  assert.equal(new Set(CODING.map((p) => p.id)).size, CODING.length);
  for (const p of CODING) assert.ok(p.prompt && p.approach && p.time && p.ideas.length >= 2 && p.edge.length, p.id);
  assert.equal(new Set(HR.map((q) => q.id)).size, HR.length);
  const two = CODING.find((p) => p.id === 'two-sum');
  const good = offlineCoding(two, 'I would keep a hash map of value to index, and for each number check if target minus the number is already in the map. That is O(n) time and O(n) space. Edge cases: negative numbers and duplicates.');
  const weak = offlineCoding(two, 'I would loop over everything twice and check all the pairs until I find it.');
  assert.ok(good.approach_ok && good.score >= 9, JSON.stringify(good));
  assert.ok(!weak.approach_ok && weak.score <= 2, JSON.stringify(weak));
});

test('placement cell: hidden below 3 students, only numbers stored, members can leave', async () => {
  const { joinCell, leaveCell, cellReport, cleanCode, _resetCells } = await import('../lib/cell.js');
  _resetCells();
  const m = (i) => `0000000000000000000000000000000${i}`;
  const stats = (apt, quant) => ({ rounds: { aptitude: apt, interview: 60, gd: null, coding: 'x', hr: 999 }, sections: { quant, logical: 50, verbal: 70 }, streak: 2, active7: 1, name: 'Asha' });
  joinCell({ code: 'nitr cse 2027', member: m(1), stats: stats(40, 30) });
  joinCell({ code: 'NITR-CSE-2027', member: m(2), stats: stats(60, 50) });
  assert.deepEqual(Object.keys(cellReport('NITR-CSE-2027')).sort(), ['code', 'minGroup', 'ready', 'students']);
  joinCell({ code: 'NITR-CSE-2027', member: m(3), stats: stats(80, 40) });
  joinCell({ code: 'NITR-CSE-2027', member: m(3), stats: stats(80, 40) }); // re-sync, not a new student
  const r = cellReport('NITR-CSE-2027');
  assert.equal(r.ready, true); assert.equal(r.students, 3);
  assert.equal(r.rounds.aptitude.avg, 60);
  assert.equal(r.rounds.hr.avg, 100);        // clamped to 100
  assert.equal(r.rounds.coding.tried, 0);    // non-numbers dropped
  assert.equal(r.weakestSection, 'quant');
  assert.ok(!JSON.stringify(r).includes('Asha'));
  leaveCell({ code: 'NITR-CSE-2027', member: m(3) });
  assert.equal(cellReport('NITR-CSE-2027').ready, false);
  assert.throws(() => cleanCode('x'));
  assert.throws(() => cleanCode('<script>'));
});

test('every coding example is correct, checked against reference solutions', async () => {
  const { CODING } = await import('../public/practice-bank.js');
  const solve = {
    'two-sum': ({ nums, target }) => { const m = new Map(); for (let i = 0; i < nums.length; i++) { if (m.has(target - nums[i])) return [m.get(target - nums[i]), i]; m.set(nums[i], i); } },
    palindrome: ({ s }) => { const t = s.toLowerCase().replace(/[^a-z0-9]/g, ''); return t === [...t].reverse().join(''); },
    'max-subarray': ({ nums }) => { let cur = nums[0], best = nums[0]; for (const x of nums.slice(1)) { cur = Math.max(x, cur + x); best = Math.max(best, cur); } return best; },
    brackets: ({ s }) => { const st = [], pair = { ')': '(', ']': '[', '}': '{' }; for (const c of s) { if ('([{'.includes(c)) st.push(c); else if (st.pop() !== pair[c]) return false; } return !st.length; },
    'first-unique': ({ s }) => { const n = {}; for (const c of s) n[c] = (n[c] || 0) + 1; return [...s].findIndex((c) => n[c] === 1); },
    'merge-sorted': ({ a, b }) => { const r = []; let i = 0, j = 0; while (i < a.length && j < b.length) r.push(a[i] <= b[j] ? a[i++] : b[j++]); return [...r, ...a.slice(i), ...b.slice(j)]; },
    'binary-search': ({ nums, target }) => { let lo = 0, hi = nums.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (nums[m] === target) return m; if (nums[m] < target) lo = m + 1; else hi = m - 1; } return -1; },
    cycle: ({ values, linkBackTo }) => {
      const nodes = values.map((v) => ({ v, next: null })); nodes.forEach((n, i) => (n.next = nodes[i + 1] || (linkBackTo >= 0 ? nodes[linkBackTo] : null)));
      let slow = nodes[0], fast = nodes[0]; while (fast && fast.next) { slow = slow.next; fast = fast.next.next; if (slow === fast) return true; } return false;
    },
    'missing-number': ({ nums }) => (nums.length * (nums.length + 1)) / 2 - nums.reduce((a, b) => a + b, 0),
    'kth-largest': ({ nums, k }) => [...nums].sort((a, b) => b - a)[k - 1],
    anagram: ({ s, t }) => [...s].sort().join('') === [...t].sort().join(''),
    stock: ({ prices }) => { let lo = Infinity, best = 0; for (const p of prices) { lo = Math.min(lo, p); best = Math.max(best, p - lo); } return best; },
  };
  for (const p of CODING) {
    assert.ok(p.examples.length >= 1, `${p.id} has an example`);
    assert.ok(solve[p.id], `${p.id} has a reference solution`);
    for (const e of p.examples) {
      assert.deepEqual(solve[p.id](e.args), e.out, `${p.id}: ${e.input}`);
      assert.equal(e.output, JSON.stringify(e.out).replace(/,/g, ', '), `${p.id}: shown output matches`);
      assert.ok(e.input && e.why && e.say, `${p.id}: example text`);
    }
  }
});

test('readiness: last 5 tries per area, untried areas left out, verdict needs 3 areas', async () => {
  const { readiness } = await import('../public/readiness.js');
  const empty = readiness({});
  assert.equal(empty.overall, null); assert.equal(empty.tried, 0); assert.equal(empty.verdict, 'start');
  const p = {
    apt: [10, 20, 60, 70, 80, 90, 100].map((score) => ({ score })), // last 5: 60..100 -> 80
    coding: [{ score: 9 }, { score: 7 }],                            // 8/10 -> 80
    scores: [{ score: 4 }],                                          // 40
    gds: [], hr: [], fits: [{ score: 38 }],
  };
  const r = readiness(p);
  const v = Object.fromEntries(r.areas.map((a) => [a.key, a.value]));
  assert.deepEqual(v, { aptitude: 80, coding: 80, gd: null, interview: 40, hr: null, fit: 38 });
  assert.equal(r.tried, 4); assert.equal(r.overall, 60); assert.equal(r.verdict, 'close');
  assert.equal(r.weakest.key, 'fit');
  assert.deepEqual(r.untried.map((a) => a.key), ['gd', 'hr']);
  assert.equal(readiness({ apt: [{ score: 90 }], coding: [{ score: 9 }] }).verdict, 'start');
});

test('interview analytics: trend, topics and speaking change', async () => {
  const { interviewStats } = await import('../public/readiness.js');
  assert.equal(interviewStats([]).n, 0);
  const h = [4, 5, 5, 6, 5, 7, 8, 7, 9, 8].map((score, i) => ({ score, difficulty: 2 + (i > 5 ? 1 : 0), at: i,
    skill: i % 2 ? 'SQL' : 'Flutter', coach: { words: 80, wpm: i < 5 ? 110 : 140, fillers: i < 5 ? 4 : 1 } }));
  const st = interviewStats(h);
  assert.equal(st.n, 10); assert.equal(st.recent, 7.8); assert.equal(st.change, 2.8);
  assert.equal(st.best, 9); assert.equal(st.topLevel, 3);
  assert.deepEqual(st.skills.map((x) => x.skill), ['SQL', 'Flutter']);
  assert.deepEqual([st.speech.early.wpm, st.speech.late.wpm], [110, 140]);
  assert.deepEqual([st.speech.early.fillersPer100, st.speech.late.fillersPer100], [5, 1.3]);
  assert.equal(interviewStats([{ score: 6 }]).change, null);
});
