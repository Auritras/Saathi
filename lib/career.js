// Career brain: voice transcript -> profile, profile x JD -> fit, adaptive interview.
import { chatJSON } from './llm.js';
import { CATEGORIES, extractSkills, canonicalSkill } from './skills.js';
import { str, clampInt, arr, redactPII } from './security.js';
import { resourcesFor } from './resources.js';

const lower = (s) => String(s || '').toLowerCase();

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
export function sanitizeProfile(p) {
  p = p && typeof p === 'object' ? p : {};
  const seen = new Set();
  const skills = [];
  for (const s of arr(p.skills, 40)) {
    const raw = str(s?.name, 40);
    if (!raw) continue;
    const c = canonicalSkill(raw);
    const name = c ? c.name : raw;
    if (seen.has(lower(name))) continue;
    seen.add(lower(name));
    skills.push({
      name,
      category: c ? c.category : CATEGORIES.includes(s?.category) ? s.category : 'Other',
      level: clampInt(s?.level, 1, 5, 2),
      evidence: str(s?.evidence, 200),
    });
  }
  return {
    name: str(p.name, 80),
    headline: str(p.headline, 160),
    summary: str(p.summary, 800),
    education: str(p.education, 240),
    goals: str(p.goals, 300),
    location: str(p.location, 80),
    skills,
    projects: arr(p.projects, 8)
      .map((x) => ({
        title: str(x?.title, 100),
        description: str(x?.description, 400),
        impact: str(x?.impact, 200),
        skills: arr(x?.skills, 10).map((s) => canonicalSkill(str(s, 40))?.name || str(s, 40)).filter(Boolean),
      }))
      .filter((x) => x.title),
    interests: arr(p.interests, 10).map((s) => str(s, 40)).filter(Boolean),
  };
}

export const PROFILE_PROMPT = `You are Saathi, a warm, honest career coach for college students across India.
The user introduced themselves by voice. The transcript may be English, Hindi, Hinglish or another
Indian language and may contain recognition errors. Build their career profile.

Reply with ONLY a JSON object, no prose:
{"name":"","headline":"one line, max 12 words","summary":"2-3 sentences, first person",
 "education":"","location":"","goals":"",
 "skills":[{"name":"","category":"${CATEGORIES.join('|')}","level":1-5,"evidence":"what they said that shows it"}],
 "projects":[{"title":"","description":"","impact":"numbers if they gave any","skills":[""]}],
 "interests":[""]}

Rules: write in English. NEVER invent skills, projects, employers or numbers the transcript does not support.
Level is your estimate from evidence (1 = mentioned, 3 = built something, 5 = deep, repeated, shipped).
Use "" or [] when something is unknown. Tags like [EMAIL] are redacted personal data: ignore them.`;

const sentencesOf = (t) =>
  String(t)
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

// "Last semester I built a crop price alert app for farmers using …" -> "Crop price alert app"
function projectTitle(s, i) {
  const m = s.match(/\b(?:built|made|created|developed|designed|worked on|did)\s+(?:an?\s+|the\s+|my\s+)?(.{3,60}?)(?=\s+(?:for|using|with|that|which|in|to|where)\b|[,.;]|$)/i);
  const t = m ? m[1].trim() : s.split(/\s+/).slice(0, 6).join(' ');
  return t ? t[0].toUpperCase() + t.slice(1) : `Project ${i + 1}`;
}

export function offlineProfile(text) {
  const sentences = sentencesOf(text);
  const nameMatch =
    text.match(/[Mm]y name is\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/) ||
    text.match(/मेरा नाम\s+(\S+)/) ||
    text.match(/\b(?:I am|I'm|This is)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
  const find = (re) => sentences.find((s) => re.test(s)) || '';
  const isProject = (s) => /\b(built|build|made|created|developed|designed|worked on|project|app|website|bot|tool)\b|बनाया/i.test(s);
  const projectSentences = [];
  sentences.forEach((s, i) => {
    if (!isProject(s)) return;
    const next = sentences[i + 1];
    // "It sends SMS alerts and 300 farmers used it." belongs to the project before it.
    projectSentences.push(next && /^(it|this|that|around|about|over)\b/i.test(next) && !isProject(next) ? `${s} ${next}` : s);
  });
  const projectSkillSet = new Set(projectSentences.flatMap((s) => extractSkills(s).map((k) => k.name)));
  const skills = extractSkills(text).map((s) => ({
    ...s,
    level: projectSkillSet.has(s.name) ? 3 : 2,
    evidence: projectSkillSet.has(s.name) ? 'Used in a project you described' : 'Mentioned in your introduction',
  }));
  const top = skills.slice(0, 3).map((s) => s.name);
  return {
    name: nameMatch ? nameMatch[1] : '',
    headline: top.length ? `Student builder · ${top.join(', ')}` : 'Student exploring tech careers',
    summary: sentences.slice(0, 2).join(' '),
    education: find(/b\.?\s?tech|b\.?sc|bca|mca|degree|college|university|\bnit\b|\biit\b|semester|year student|class 12/i),
    goals: find(/want to|goal|dream|become|aspire|looking for|internship|job|career|बनना/i),
    location: '',
    skills,
    projects: projectSentences.slice(0, 4).map((s, i) => ({
      title: projectTitle(s, i),
      description: s,
      impact: (s.match(/\b\d[\d,.]*\+?\s*(?:%|lakh\b|[a-z]{3,})/i) || [''])[0],
      skills: extractSkills(s).map((k) => k.name),
    })),
    interests: [],
  };
}

export async function buildProfile(transcript) {
  const { text, found } = redactPII(str(transcript, 6000));
  if (text.length < 20) return { error: 'Tell Saathi a little more about yourself first (a few sentences).' };
  const res = await chatJSON({ system: PROFILE_PROMPT, user: text, fallback: () => offlineProfile(text) });
  const profile = sanitizeProfile(res.data);
  // Safety net: anything the dictionary sees in the transcript but the model dropped.
  const have = new Set(profile.skills.map((s) => lower(s.name)));
  for (const s of extractSkills(text)) {
    if (!have.has(lower(s.name))) profile.skills.push({ ...s, level: 2, evidence: 'Mentioned in your introduction' });
  }
  return { profile, provider: res.provider, model: res.model, receipt: res.receipt, redacted: found };
}

// ---------------------------------------------------------------------------
// Job fit (ResumeFit-style ATS match)
// ---------------------------------------------------------------------------
export function atsScore(profile, jd) {
  const required = extractSkills(jd);
  const have = new Set(profile.skills.map((s) => lower(s.name)));
  for (const p of profile.projects) for (const s of p.skills) have.add(lower(s));
  const matched = required.filter((s) => have.has(lower(s.name)));
  const missing = required.filter((s) => !have.has(lower(s.name)));
  const evidenced = matched.filter((s) =>
    profile.projects.some((p) => p.skills.some((k) => lower(k) === lower(s.name)) || lower(p.description).includes(lower(s.name)))
  );
  const coverage = required.length ? matched.length / required.length : 0;
  const proof = matched.length ? evidenced.length / matched.length : 0;
  return {
    score: Math.round(100 * (0.75 * coverage + 0.25 * proof)),
    required: required.map((s) => s.name),
    matched: matched.map((s) => s.name),
    missing: missing.map((s) => s.name),
    evidenced: evidenced.map((s) => s.name),
  };
}

const FIT_PROMPT = `You are Saathi, a resume coach. Given a candidate profile, a job description and an
ATS keyword analysis, reply with ONLY JSON:
{"verdict":"one honest sentence","summary":"2 sentences, first person, for the top of a resume aimed at THIS job, only facts from the profile","bullets":["3-5 resume bullets rewritten for THIS job, action verb first, only using facts from the profile"],
 "gap_plan":[{"skill":"","why":"why this job needs it","first_step":"a concrete thing to do this week, free resources preferred"}]}
Never invent experience. Cover each missing skill in gap_plan (max 5).`;

function offlineFit(profile, ats) {
  const bullets = profile.projects.slice(0, 4).map((p) => {
    const used = p.skills.length ? ` using ${p.skills.slice(0, 3).join(', ')}` : '';
    const what = p.title.replace(/^Project \d+:?\s*/, '');
    return `Built ${what[0]?.toLowerCase() + what.slice(1)}${used}${p.impact ? `, reaching ${p.impact}` : ''}.`;
  });
  if (!bullets.length && ats.matched.length) bullets.push(`Hands-on experience with ${ats.matched.join(', ')}.`);
  return {
    verdict:
      ats.score >= 70
        ? 'Strong match: apply now and lead with your project evidence.'
        : ats.score >= 40
        ? 'Partial match: close one or two gaps with a small project before applying.'
        : 'Early match: treat this role as a 4-6 week learning target.',
    bullets,
    gap_plan: ats.missing.slice(0, 5).map((skill) => ({
      skill,
      why: `Listed in the job description; recruiters' ATS filters will look for "${skill}".`,
      first_step: `Build a weekend mini-project with ${skill} and push it to GitHub with a short README.`,
    })),
  };
}

export async function jobFit(profileIn, jdIn, langIn) {
  const lang = pickLang(langIn);
  const profile = sanitizeProfile(profileIn);
  const jd = redactPII(str(jdIn, 8000)).text;
  if (jd.length < 40) return { error: 'Paste a fuller job description (at least a few lines).' };
  const ats = atsScore(profile, jd);
  const res = await chatJSON({
    system: FIT_PROMPT,
    user: JSON.stringify({ profile, job_description: jd, ats }),
    fallback: () => offlineFit(profile, ats),
  });
  const d = res.data || {};
  return {
    ...ats,
    verdict: str(d.verdict, 300),
    summary: str(d.summary, 400),
    bullets: arr(d.bullets, 6).map((b) => str(b, 300)).filter(Boolean),
    gapPlan: arr(d.gap_plan, 5)
      .map((g) => ({ skill: str(g?.skill, 40), why: str(g?.why, 240), firstStep: str(g?.first_step, 300) }))
      .filter((g) => g.skill)
      .map((g, i) => ({ ...g, week: i + 1, resources: resourcesFor(canonicalSkill(g.skill)?.name || g.skill, lang) })),
    provider: res.provider,
    model: res.model,
    receipt: res.receipt,
  };
}

// ---------------------------------------------------------------------------
// Adaptive mock interview: difficulty 1-5 moves with every graded answer.
// ---------------------------------------------------------------------------
const BANK = {
  easy: [
    'Explain {skill} to a first-year student in two minutes. Where have you used it?',
    'Walk me through one thing you built with {skill}. What exactly was your part?',
  ],
  medium: [
    'Tell me about a bug or mistake you hit while working with {skill}. How did you find and fix it?',
    'If you had to build a small production app with {skill}, how would you structure it and what trade-offs would you watch?',
  ],
  hard: [
    'Design something with {skill} that must serve 1 lakh users during a festival sale. What breaks first, and how do you know?',
    'Compare {skill} with an alternative you know. When would you deliberately NOT choose {skill}?',
  ],
  behavioral: [
    'Tell me about a time your team disagreed on something important. What did you do?',
    'Describe something you taught yourself recently. How did you learn it so quickly?',
    'Tell me about a deadline you nearly missed. What happened, and what would you change?',
  ],
};
const tier = (d) => (d <= 2 ? 'easy' : d === 3 ? 'medium' : 'hard');

export function sanitizeHistory(h) {
  return arr(h, 20).map((t) => ({
    q: str(t?.q, 400),
    a: str(t?.a, 2000),
    score: clampInt(t?.score, 0, 10, 5),
    difficulty: clampInt(t?.difficulty, 1, 5, 2),
  }));
}

export function nextDifficulty(d, score) {
  if (score >= 7) return Math.min(5, d + 1);
  if (score <= 4) return Math.max(1, d - 1);
  return d;
}

export function offlineGrade(question, answer, skill) {
  const words = answer.split(/\s+/).filter(Boolean).length;
  let score = 1;
  const strengths = [];
  const improve = [];
  if (words >= 40) { score += 3; strengths.push('Good depth'); } else improve.push('Say more: aim for 60-120 words with one concrete example.');
  if (words >= 80) score += 1;
  if (/\b(because|so that|result|learned|learnt|for example|for instance|therefore|trade-?off)\b/i.test(answer)) {
    score += 2; strengths.push('You explained the reasoning');
  } else improve.push('Explain WHY you made your choices, not only what you did.');
  if (/\d/.test(answer)) { score += 1; strengths.push('Used numbers'); } else improve.push('Add one number: users, time saved, accuracy, team size.');
  if (skill && lower(answer).includes(lower(skill))) { score += 2; strengths.push(`Stayed on ${skill}`); }
  else if (/\b(i|we)\b/i.test(answer)) score += 1;
  score = Math.min(10, score);
  return {
    score,
    feedback: score >= 7 ? 'Solid answer. Next one will be harder.' : score <= 4 ? 'Let us build up: the next question is a bit easier.' : 'Decent. Sharpen it with a concrete example.',
    strengths,
    improve,
  };
}

function offlineQuestion(profile, history, difficulty) {
  const asked = new Set(history.map((t) => t.q));
  const skills = [...profile.skills].sort((a, b) => b.level - a.level).map((s) => s.name);
  const n = history.length;
  const useBehavioral = !skills.length || n % 3 === 2;
  const pool = useBehavioral ? BANK.behavioral : BANK[tier(difficulty)];
  const skill = skills.length ? skills[n % Math.min(skills.length, 4)] : '';
  for (let i = 0; i < pool.length; i++) {
    const text = pool[(n + i) % pool.length].replace('{skill}', skill);
    if (!asked.has(text)) return { text, skill: useBehavioral ? '' : skill, type: useBehavioral ? 'behavioral' : 'technical' };
  }
  return { text: BANK.behavioral[n % BANK.behavioral.length], skill: '', type: 'behavioral' };
}

// Languages Gnani can both hear and speak. Odia is not among them yet.
export const LANGS = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'bn-IN': 'Bengali', 'te-IN': 'Telugu', 'ta-IN': 'Tamil',
  'mr-IN': 'Marathi', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam', 'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi',
};
export const pickLang = (l) => (Object.hasOwn(LANGS, l) ? l : 'en-IN');

export function languageRule(lang) {
  if (lang === 'en-IN') return '';
  const n = LANGS[lang];
  return `\n\nLanguage: write every question, feedback, strength and improvement in ${n}, in ${n} script.
Keep technical terms (Python, API, database, React) in English. The candidate may answer in ${n}, English or a mix:
grade the content, reasoning and examples, never their English fluency.`;
}

const IV_PROMPT = `You are Saathi, a friendly but rigorous interviewer for Indian campus placements.
Difficulty is 1 (fresher basics) to 5 (senior-level design). You receive the candidate, the current
difficulty, the last question and their answer (may be empty at the start), and questions already asked.
If an answer is present, grade it 0-10 (structure, correctness, specifics, ownership). Then ask ONE next question:
if score >= 7 raise difficulty by 1, if score <= 4 lower it by 1. Mix technical questions on their real skills with
an occasional behavioral one. Never repeat a question. Reply ONLY JSON:
{"grade":{"score":0,"feedback":"one encouraging, specific sentence","strengths":[""],"improve":[""]} or null,
 "next_question":{"text":"","skill":"","type":"technical|behavioral"}}`;

// Models sometimes label a question "backend_design"; show "Backend design".
function prettySkill(s) {
  const t = str(s, 40).replace(/[_-]+/g, ' ').trim();
  if (!t) return '';
  const known = canonicalSkill(t);
  if (known) return known.name;
  return t === t.toUpperCase() || t === t.toLowerCase() ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t;
}

export async function interviewTurn(body) {
  const profile = sanitizeProfile(body.profile);
  const history = sanitizeHistory(body.history);
  const difficulty = clampInt(body.difficulty, 1, 5, 2);
  const question = str(body.question, 400);
  const questionSkill = str(body.questionSkill, 40);
  const answer = redactPII(str(body.answer, 2000)).text;
  const lang = pickLang(body.lang);

  const res = await chatJSON({
    system: IV_PROMPT + languageRule(lang),
    user: JSON.stringify({
      candidate: {
        headline: profile.headline,
        skills: profile.skills.slice(0, 12).map((s) => `${s.name} (${s.level}/5)`),
        projects: profile.projects.map((p) => p.title),
      },
      difficulty,
      last_question: question,
      answer,
      already_asked: history.map((t) => t.q),
    }),
    fallback: () => {
      const grade = question && answer ? offlineGrade(question, answer, questionSkill) : null;
      const d = grade ? nextDifficulty(difficulty, grade.score) : difficulty;
      return { grade, next_question: offlineQuestion(profile, [...history, ...(question ? [{ q: question }] : [])], d) };
    },
  });

  const g = res.data?.grade;
  let grade = null;
  if (question && answer) {
    // A model that skips the grade must not swallow the answer: grade it offline.
    grade = g && Number.isFinite(Number(g.score))
      ? {
          score: clampInt(g.score, 0, 10, 5),
          feedback: str(g.feedback, 300),
          strengths: arr(g.strengths, 4).map((s) => str(s, 160)).filter(Boolean),
          improve: arr(g.improve, 4).map((s) => str(s, 200)).filter(Boolean),
        }
      : offlineGrade(question, answer, questionSkill);
  }
  const newDifficulty = grade ? nextDifficulty(difficulty, grade.score) : difficulty;
  const nq = res.data?.next_question || {};
  // Offline rules only know English; say so rather than pretend.
  const next = str(nq.text, 400)
    ? { text: str(nq.text, 400), skill: prettySkill(nq.skill), type: nq.type === 'behavioral' ? 'behavioral' : 'technical', lang: res.provider === 'offline' ? 'en-IN' : lang }
    : { ...offlineQuestion(profile, history, newDifficulty), lang: 'en-IN' };
  return { grade, difficulty: newDifficulty, question: next, provider: res.provider, model: res.model, receipt: res.receipt };
}
