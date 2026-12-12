// Group discussion (GD) practice, the round most Indian campus placements run
// before interviews. Three AI candidates argue a topic in their own voices; the
// student has to get a word in. Scoring mixes fixed, explainable measures
// (share of talk, initiative, summing up) with model feedback on content.
import { chatJSON } from './llm.js';
import { str, arr, clampInt, redactPII, HttpError } from './security.js';
import { pickLang, languageRule } from './career.js';

export const PERSONAS = [
  { id: 'ananya', name: 'Ananya', voice: 'Sneha', pitch: 1.15, stance: 'for', style: 'confident, quotes data, likes to open and steer the discussion' },
  { id: 'rohan', name: 'Rohan', voice: 'Devansh', pitch: 0.85, stance: 'against', style: 'sceptical, challenges claims, sometimes talks over others' },
  { id: 'meera', name: 'Meera', voice: 'Kalpana', pitch: 1.0, stance: 'balanced', style: 'calm, brings ground-level examples from small towns, looks for middle ground' },
];
const BY_ID = new Map(PERSONAS.map((p) => [p.id, p]));
export const publicPersonas = () => PERSONAS.map(({ id, name, voice, pitch, stance }) => ({ id, name, voice, pitch, stance }));

// Offline lines, so a GD still runs when no model is reachable.
const BANK = {
  'Should AI replace teachers in Indian classrooms?': {
    ananya: [
      'Let me start. India has one teacher for every thirty-odd students and lakhs of vacancies. AI tutors can give every child personal attention that our system simply cannot.',
      'Look at the numbers from adaptive learning apps: students who practise with instant feedback improve faster. That is exactly what an overloaded teacher cannot give.',
      'I am not saying remove the human. I am saying the routine work, grading and drills, should move to AI so teachers can mentor.',
    ],
    rohan: [
      'I strongly disagree. A teacher does not just transfer information, they notice when a child is hungry or scared. No model does that.',
      'And who builds these AI tools? Most do not even understand Odia or Santali properly. We would be widening the gap, not closing it.',
      'Half our rural schools struggle with electricity and internet. Talking about replacing teachers with AI there is honestly unrealistic.',
    ],
    meera: [
      'In my village school the science teacher handled three classes at once. A tablet with lessons in our own language would have helped her, not replaced her.',
      'Maybe the real question is not replace versus not replace, but which tasks. Attendance, worksheets, doubt-solving at night, those can go to AI.',
      'If we train teachers to use AI well, we get the best of both. Without that training, the tools will sit in a cupboard like many smart boards did.',
    ],
  },
  'Is a college degree still necessary to get a tech job?': {
    ananya: [
      'I will open. Many product companies now hire on skills: GitHub, internships, hackathons. A degree is a filter, not proof of ability.',
      'Look at the number of self-taught developers in Indian startups. The market is clearly rewarding what you can build.',
      'Free resources like NPTEL and open-source projects mean a motivated student can learn what a degree teaches, often faster.',
    ],
    rohan: [
      'That works for a few exceptional people. Mass recruiters and government roles still ask for a degree in the eligibility criteria.',
      'A degree also gives fundamentals: operating systems, networks, maths. Bootcamps skip those and it shows in interviews.',
      'And for students from small towns, college is the only place they get a network, placements and a hostel to study in.',
    ],
    meera: [
      'From what I have seen, it is both. The degree gets you shortlisted, and the projects get you selected.',
      'A friend from a tier-3 college got placed only because of her open-source work. The degree alone was not enough for her.',
      'So the answer may be: do not depend on the degree, but do not throw it away either. Use the four years to build proof.',
    ],
  },
  'Work from home is here to stay': {
    ananya: [
      'Let me begin. Remote work let lakhs of people stay in their home towns instead of migrating to Bengaluru. That is a huge win for tier-2 cities.',
      'Companies saved on office rent and widened their hiring pool. Productivity data from many firms did not drop.',
      'Hybrid is the realistic future: two or three days in office, the rest from home.',
    ],
    rohan: [
      'I disagree. Freshers learn by sitting next to seniors. On video calls nobody mentors you properly.',
      'Many Indian homes do not have a quiet room or stable power. Work from home assumes a middle-class setup.',
      'And several big companies have already called people back to office. The trend is reversing.',
    ],
    meera: [
      'For women in my town, remote work meant they could take a job at all. That matters a lot.',
      'But I agree with the mentoring point. Maybe juniors should come in more and seniors can be more flexible.',
      'So it is here to stay for some roles, not for all. Field work, manufacturing and support teams still need people on site.',
    ],
  },
  'Should coding be compulsory from Class 6?': {
    ananya: [
      'I will start. Coding teaches logical thinking, and every job is becoming digital. Starting at Class 6 builds that early.',
      'Countries that introduced computing early now have deeper talent pools. India cannot afford to fall behind.',
      'It does not need expensive computers. Block-based coding and even unplugged activities work.',
    ],
    rohan: [
      'Compulsory is the problem. Many schools lack trained teachers even for maths. Adding coding will become rote learning of syntax.',
      'Children also need time for sports, arts and reading. We keep adding subjects and adding pressure.',
      'Make it available, make it fun, but do not make it another exam.',
    ],
    meera: [
      'In government schools near me, the computer lab is often locked. Policy alone will not fix that.',
      'Maybe start with computational thinking inside maths and science, then offer coding as an elective.',
      'If teachers are trained first, I think students will pick it up quickly and enjoy it.',
    ],
  },
};
export const TOPICS = Object.keys(BANK);

const REPLIES_TO_YOU = [
  (n) => `Building on what ${n} said, I think that point deserves more weight.`,
  (n) => `I hear ${n}, but I see it differently.`,
  (n) => `${n} made a fair point. Let me add one thing.`,
  (n) => `Sorry to cut in, but ${n}, does that really hold for rural India?`,
];

const PROMPT = `You run a realistic Indian campus-placement group discussion (GD) with three AI candidates and one
real student. You receive the topic, the AI participants (id, name, stance, style), the student's name and the
transcript so far. Write the NEXT 1 or 2 turns from AI participants only.
Rules: each turn 1-3 sentences, at most 45 words, spoken style. Stay in character and stance. Build on, question or
counter earlier points by name; do not repeat points already made. If the student just spoke, the first turn must
respond to their specific point, sometimes agreeing, sometimes pushing back. Leave natural openings for the student
and occasionally invite them in by name. If there is no transcript yet, open the discussion.
Never invent precise statistics, surveys or company policies; argue from everyday Indian examples and common knowledge.
Reply ONLY JSON: {"turns":[{"speaker":"ananya|rohan|meera","text":""}]}`;

const SCORE_PROMPT = `You are a GD panelist at an Indian campus placement. Assess only the student ("you" in the
transcript) on content: relevance, new points, examples or data, logic. Also give feedback. Reply ONLY JSON:
{"content":0-10,"verdict":"one honest sentence","strengths":["max 3"],"improve":["max 3, concrete"],"best_point":"their strongest line, quoted or paraphrased"}`;

function sanitizeTranscript(t) {
  return arr(t, 80)
    .map((x) => ({ who: x?.who === 'you' ? 'you' : BY_ID.has(x?.who) ? x.who : null, text: str(x?.text, 600) }))
    .filter((x) => x.who && x.text);
}

export function sanitizeTopic(t) {
  const s = str(t, 200);
  if (s.length < 8) throw new HttpError(400, 'Pick a GD topic');
  return redactPII(s).text;
}

function offlineTurns(topic, transcript, userName) {
  const lines = BANK[topic];
  const last = transcript.at(-1);
  const spoken = new Set(transcript.map((t) => t.text));
  const aiCount = transcript.filter((t) => t.who !== 'you').length;
  const order = ['ananya', 'rohan', 'meera'];
  const turns = [];
  const pickLine = (id) => {
    const pool = lines?.[id] || [];
    const fresh = pool.find((l) => !spoken.has(l) && !turns.some((t) => t.text === l));
    if (fresh) return fresh;
    const generic = {
      ananya: 'Let me bring us back to the core question. We need a clear position, and I think the evidence supports change.',
      rohan: 'I still think we are ignoring the practical problems on the ground.',
      meera: 'Maybe we can agree on a middle path that works for small towns too.',
    };
    return generic[id];
  };
  let next = order[aiCount % 3];
  if (last?.who === next) next = order[(aiCount + 1) % 3];
  if (last?.who === 'you') {
    const lead = REPLIES_TO_YOU[aiCount % REPLIES_TO_YOU.length](userName || 'you');
    turns.push({ speaker: next, text: `${lead} ${pickLine(next)}` });
  } else {
    turns.push({ speaker: next, text: pickLine(next) });
  }
  return { turns };
}

export async function gdTurn(body) {
  const topic = sanitizeTopic(body.topic);
  const lang = pickLang(body.lang);
  const userName = str(body.userName, 40) || 'the student';
  const transcript = sanitizeTranscript(body.transcript).map((t) => ({ ...t, text: t.who === 'you' ? redactPII(t.text).text : t.text }));
  const res = await chatJSON({
    system: PROMPT + languageRule(lang).replace('question, feedback, strength and improvement', 'turn'),
    user: JSON.stringify({
      topic,
      participants: PERSONAS.map(({ id, name, stance, style }) => ({ id, name, stance, style })),
      student_name: userName,
      transcript: transcript.slice(-14).map((t) => ({ speaker: t.who === 'you' ? userName : BY_ID.get(t.who).name, text: t.text })),
    }),
    maxTokens: 400,
    temperature: 0.8,
    fallback: () => offlineTurns(topic, transcript, userName),
  });
  let turns = arr(res.data?.turns, 2)
    .map((t) => ({ speaker: lowerId(t?.speaker), text: str(t?.text, 400) }))
    .filter((t) => BY_ID.has(t.speaker) && t.text);
  if (!turns.length) turns = offlineTurns(topic, transcript, userName).turns;
  return { turns, provider: res.provider, model: res.model, receipt: res.receipt };
}

function lowerId(s) {
  const v = String(s || '').toLowerCase().trim();
  return BY_ID.has(v) ? v : PERSONAS.find((p) => p.name.toLowerCase() === v)?.id || '';
}

// Fixed measures a GD panel watches for.
export function gdMetrics(transcript) {
  const words = (s) => s.split(/\s+/).filter(Boolean).length;
  const total = transcript.reduce((n, t) => n + words(t.text), 0) || 1;
  const mine = transcript.filter((t) => t.who === 'you');
  const myWords = mine.reduce((n, t) => n + words(t.text), 0);
  const share = myWords / total;
  const firstIdx = transcript.findIndex((t) => t.who === 'you');
  const names = PERSONAS.map((p) => p.name.toLowerCase());
  const listened = mine.filter((t) => {
    const s = t.text.toLowerCase();
    return names.some((n) => s.includes(n)) || /\b(agree|disagree|as (he|she|they) said|building on|adding to|point|सहमत|बात)\b/i.test(t.text);
  }).length;
  const evidence = mine.filter((t) => /\d|\b(for example|for instance|such as|like in|data|survey|study|उदाहरण)\b/i.test(t.text)).length;
  const lastMine = mine.at(-1)?.text || '';
  const summed = /\b(to sum up|to conclude|in conclusion|summari[sz]e|overall|so we agree|in short|कुल मिलाकर|निष्कर्ष)\b/i.test(lastMine);
  const clamp = (v) => Math.max(0, Math.min(10, Math.round(v)));
  // Four speakers: a fair share is ~25%. Too little and too much both cost marks.
  const participation = clamp(10 - Math.abs(share - 0.25) * 32);
  const initiative = clamp((firstIdx === 0 ? 6 : firstIdx > 0 && firstIdx <= 2 ? 4 : firstIdx > 0 ? 2 : 0) + Math.min(4, mine.length));
  const listening = clamp(mine.length ? 3 + (listened / mine.length) * 7 : 0);
  const summary = clamp(summed ? 10 : mine.length ? 3 : 0);
  return {
    share: Math.round(share * 100), turns: mine.length, words: myWords, opened: firstIdx === 0,
    evidenceTurns: evidence, participation, initiative, listening, summary,
  };
}

export async function gdScore(body) {
  const topic = sanitizeTopic(body.topic);
  const lang = pickLang(body.lang);
  const transcript = sanitizeTranscript(body.transcript).map((t) => ({ ...t, text: t.who === 'you' ? redactPII(t.text).text : t.text }));
  if (!transcript.some((t) => t.who === 'you')) return { error: 'You did not speak in this GD. Jump in at least once, then score it.' };
  const m = gdMetrics(transcript);
  const res = await chatJSON({
    system: SCORE_PROMPT + languageRule(lang).replace('question, feedback, strength and improvement', 'verdict, strength, improvement and best_point'),
    user: JSON.stringify({ topic, transcript: transcript.map((t) => ({ speaker: t.who === 'you' ? 'you' : BY_ID.get(t.who).name, text: t.text })) }),
    maxTokens: 500,
    fallback: () => ({
      content: Math.min(10, 2 + m.evidenceTurns * 2 + Math.min(4, Math.floor(m.words / 40))),
      verdict: m.share < 12 ? 'You had good moments, but the panel barely heard you. Get in earlier and more often.'
        : m.share > 45 ? 'Strong presence, but you dominated. Panels mark down candidates who do not let others speak.'
        : 'Balanced participation. Now sharpen each point with one example or number.',
      strengths: [m.opened && 'You opened the discussion', m.evidenceTurns && 'You backed points with examples or data', m.summary >= 10 && 'You summed up'].filter(Boolean),
      improve: [!m.opened && 'Try to open: a clear first line earns initiative marks', !m.evidenceTurns && 'Add one example, statistic or real case to each point', m.summary < 10 && 'Close with "To sum up..." and bring both sides together'].filter(Boolean),
      best_point: '',
    }),
  });
  const d = res.data || {};
  const content = clampInt(d.content, 0, 10, 5);
  const parts = { participation: m.participation, initiative: m.initiative, content, listening: m.listening, summary: m.summary };
  const overall = Math.round((m.participation + m.initiative + content * 2 + m.listening + m.summary) / 6 * 10) / 10;
  return {
    overall, parts, metrics: m,
    verdict: str(d.verdict, 300),
    strengths: arr(d.strengths, 3).map((s) => str(s, 200)).filter(Boolean),
    improve: arr(d.improve, 3).map((s) => str(s, 220)).filter(Boolean),
    bestPoint: str(d.best_point, 300),
    provider: res.provider, model: res.model, receipt: res.receipt,
  };
}
