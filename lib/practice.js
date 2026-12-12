// Coding round (explained out loud), HR coach and recruiter messages.
// Every call has an offline fallback so the feature never dead-ends.
import { chatJSON } from './llm.js';
import { HttpError, str, arr, clampInt, redactPII } from './security.js';
import { sanitizeProfile, pickLang, LANGS } from './career.js';
import { CODING, HR, OUTREACH } from '../public/practice-bank.js';

const lower = (s) => String(s || '').toLowerCase();
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const feedbackLang = (lang) => (lang === 'en-IN' ? '' : `\nWrite feedback, strengths and improvements in ${LANGS[lang]}, in ${LANGS[lang]} script; keep technical terms in English. The student may speak ${LANGS[lang]}, English or a mix: judge the content, never their English.`);
const list = (v, n, len) => arr(v, n).map((s) => str(s, len)).filter(Boolean);
const brief = (p) => ({
  name: p.name, headline: p.headline, education: p.education, goals: p.goals,
  skills: p.skills.slice(0, 10).map((s) => s.name),
  projects: p.projects.slice(0, 4).map((x) => ({ title: x.title, what: x.description, result: x.impact })),
});

// ---------------------------------------------------------------- coding --
const CODE_PROMPT = `You are a technical interviewer at an Indian campus placement. The candidate explains, out loud,
how they would solve a coding problem. They do not write code: grade the thinking.
Score 0-10: correct approach (4), time and space complexity stated and right (3), edge cases (2), clarity (1).
Compare with the reference approach, but accept any correct approach. Never invent what they said.
The approach must name a concrete method (a data structure or algorithm) and the steps. Vague statements such as
"I would use an efficient data structure" earn nothing: if no concrete method is named, approach_ok is false and the
score is at most 3, however good the complexity sounds.
Reply ONLY JSON: {"score":0,"verdict":"one sentence","approach_ok":true,"their_complexity":"what they said, or 'not stated'",
"strengths":[""],"improve":[""]}`;

export function offlineCoding(prob, text) {
  const t = lower(text);
  const hit = prob.ideas.filter((g) => g.some((w) => t.includes(w)));
  const saidBigO = /o\s*\(\s*(1|n|log|n\s*log|n\s*\+\s*m|n\^?2|n\s*\*|k)/i.test(text) || /\b(linear|constant|logarithmic|quadratic)\b/i.test(text);
  const edges = /\b(edge|empty|null|negative|duplicate|zero|overflow|single|corner)\b/i.test(text);
  const approachOk = hit.length === prob.ideas.length;
  const score = Math.min(10, Math.round((hit.length / prob.ideas.length) * 4 + (saidBigO ? 3 : 0) + (edges ? 2 : 0) + (words(text) >= 25 ? 1 : 0)));
  return {
    score,
    verdict: approachOk ? 'Your approach matches the efficient one.' : hit.length ? 'Part of the idea is there; the key step is missing.' : 'This misses the key idea. Read the model approach, then explain it back in your own words.',
    approach_ok: approachOk,
    their_complexity: saidBigO ? 'stated' : 'not stated',
    strengths: [approachOk ? 'Right core idea' : '', saidBigO ? 'You stated the complexity' : '', edges ? 'You thought about edge cases' : ''].filter(Boolean),
    improve: [saidBigO ? '' : `Say the time and space complexity out loud (here: ${prob.time} time, ${prob.space} space).`,
      edges ? '' : `Mention edge cases, for example ${prob.edge.join(' or ')}.`,
      approachOk ? '' : 'Start with a brute force, say its cost, then improve it step by step.'].filter(Boolean),
  };
}

export async function gradeCoding(body) {
  const prob = CODING.find((p) => p.id === body?.id);
  if (!prob) throw new HttpError(400, 'Unknown problem');
  const answer = redactPII(str(body.answer, 3000)).text;
  if (words(answer) < 5) throw new HttpError(400, 'Explain your approach in a few sentences first');
  const lang = pickLang(body.lang);
  const res = await chatJSON({
    system: CODE_PROMPT + feedbackLang(lang),
    user: JSON.stringify({ problem: prob.prompt, reference: { approach: prob.approach, time: prob.time, space: prob.space, edge_cases: prob.edge }, explanation: answer }),
    maxTokens: 700,
    fallback: () => offlineCoding(prob, answer),
  });
  const d = Number.isFinite(Number(res.data?.score)) ? { ...res.data } : offlineCoding(prob, answer);
  // Guard against generous grading: an explanation that names none of the key
  // techniques for this problem cannot pass, whatever the model said.
  const named = prob.ideas.filter((g) => g.some((w) => lower(answer).includes(w))).length;
  if (!named && res.provider !== 'offline') { d.score = Math.min(Number(d.score), 4); d.approach_ok = false; }
  // The reverse: every key technique named, yet a near-zero grade (a bad or stale
  // cached reply). Trust the rule-based grade instead.
  if (named === prob.ideas.length && Number(d.score) <= 3 && res.provider !== 'offline') Object.assign(d, offlineCoding(prob, answer));
  return {
    provider: res.provider, model: res.model, receipt: res.receipt,
    score: clampInt(d.score, 0, 10, 5), verdict: str(d.verdict, 300), approachOk: Boolean(d.approach_ok),
    theirComplexity: str(d.their_complexity, 80), strengths: list(d.strengths, 3, 160), improve: list(d.improve, 3, 220),
    model_answer: { approach: prob.approach, time: prob.time, space: prob.space, edge: prob.edge },
  };
}

// -------------------------------------------------------------------- HR --
const DRAFT_PROMPT = `You write a spoken answer for a student's campus placement HR interview.
Use ONLY facts in the profile; never invent companies, numbers, awards or experience. First person, warm and plain,
60-120 words, about 45 seconds when spoken. Reply ONLY JSON: {"answer":"<the full spoken answer, never empty>"}`;
const REVIEW_PROMPT = `You are an HR interviewer at an Indian campus placement. Grade the student's spoken answer to the
question 0-10: relevance (3), a specific example or proof (3), structure (2), honesty and attitude (2).
Reply ONLY JSON: {"score":0,"feedback":"one specific sentence","strengths":[""],"improve":[""]}`;

function offlineDraft(qid, p) {
  const proj = p.projects[0];
  const skills = p.skills.slice(0, 3).map((s) => s.name).join(', ');
  const me = `I am ${p.name || 'a student'}${p.education ? `, ${p.education}` : ''}.`;
  const built = proj ? ` I built ${proj.title}${proj.impact ? `, and ${proj.impact}` : ''}.` : '';
  const goal = p.goals ? ` What I want next: ${p.goals.replace(/\.$/, '')}.` : '';
  const lines = {
    about: `${me}${skills ? ` I work mostly with ${skills}.` : ''}${built}${goal}`,
    hire: `I learn fast and I finish what I start.${built} I work with ${skills || 'the tools the role needs'}, and I would bring the same ownership to this team.`,
    strengths: `My strength is building things end to end.${built} My weakness is that I take on too much at once, so I now plan my week and say no earlier.`,
    future: `In five years I want to be the person my team trusts with hard problems in ${skills || 'my area'}, and to be mentoring juniors the way I do now.${goal}`,
    relocate: 'Yes, I am open to relocating and to shift work. I would like to know the shift pattern so I can plan well.',
    failure: `Early in one project I skipped testing to save time, and it broke in front of users. I fixed it the same day, added checks, and now I test before every release.${built}`,
    company: `I want to work on products people rely on every day.${built} I would like to learn from a team that builds at a larger scale.`,
    conflict: 'In a team project, a teammate and I disagreed about the design. I asked to hear their reasons first, we tried both ideas on a small part, and chose the one that worked better. We finished on time.',
  };
  return { answer: lines[qid] || lines.about };
}

export async function hrDraft(body) {
  const q = HR.find((x) => x.id === body?.id);
  if (!q) throw new HttpError(400, 'Unknown question');
  const p = sanitizeProfile(body.profile);
  const lang = pickLang(body.lang);
  const res = await chatJSON({
    system: DRAFT_PROMPT + (lang === 'en-IN' ? '' : `\nWrite the answer in ${LANGS[lang]}, in ${LANGS[lang]} script, keeping technical terms in English.`),
    user: JSON.stringify({ question: q.q, tip: q.tip, profile: brief(p) }),
    maxTokens: 500,
    fallback: () => offlineDraft(q.id, p),
  });
  const answer = str(res.data?.answer, 1200);
  // An empty model answer falls back to the template, and says so.
  if (!answer) return { provider: 'offline', model: 'rules', receipt: null, answer: offlineDraft(q.id, p).answer };
  return { provider: res.provider, model: res.model, receipt: res.receipt, answer };
}

function offlineReview(text) {
  const n = words(text);
  const proof = /\d|\b(built|led|won|made|created|improved|users|students|farmers|project)\b/i.test(text);
  const score = Math.max(2, Math.min(9, (n >= 40 ? 3 : n >= 20 ? 2 : 1) + (proof ? 3 : 0) + (n <= 200 ? 2 : 1) + 1));
  return {
    score,
    feedback: proof ? 'You backed your answer with something real. Keep that.' : 'Add one specific example: what you did and what came of it.',
    strengths: [proof ? 'Specific proof' : '', n >= 40 && n <= 200 ? 'Good length' : ''].filter(Boolean),
    improve: [proof ? '' : 'Name a project, a number or a result.', n < 40 ? 'Say a little more: aim for 45 seconds.' : '', n > 200 ? 'Trim it to the strongest two points.' : ''].filter(Boolean),
  };
}

export async function hrReview(body) {
  const q = HR.find((x) => x.id === body?.id);
  if (!q) throw new HttpError(400, 'Unknown question');
  const answer = redactPII(str(body.answer, 3000)).text;
  if (words(answer) < 5) throw new HttpError(400, 'Give a fuller answer first');
  const lang = pickLang(body.lang);
  const res = await chatJSON({
    system: REVIEW_PROMPT + feedbackLang(lang),
    user: JSON.stringify({ question: q.q, what_good_looks_like: q.tip, answer }),
    maxTokens: 500,
    fallback: () => offlineReview(answer),
  });
  const d = Number.isFinite(Number(res.data?.score)) ? res.data : offlineReview(answer);
  return { provider: res.provider, model: res.model, receipt: res.receipt, score: clampInt(d.score, 0, 10, 5), feedback: str(d.feedback, 300), strengths: list(d.strengths, 3, 160), improve: list(d.improve, 3, 220) };
}

// -------------------------------------------------------------- outreach --
const OUT_PROMPT = `You write a short professional message in English for an Indian college student who is looking for
a job or internship. The student described what they want, possibly in Hindi, another Indian language or a mix:
understand it, then write the message in clear, polite, natural English. Use ONLY facts from the profile and their
description: never invent projects, numbers, mutual contacts or claims. No flattery, no "I hope this finds you well".
Reply ONLY JSON: {"subject":"<email subject line, or empty for LinkedIn notes and referral messages>","message":"<the full message, never empty>"}`;
const LIMITS = { recruiter: '90-130 words, ending with a clear ask for a call or the next step', alumni: 'under 300 characters (a LinkedIn connection note)', referral: '70-110 words, naming the role and offering their resume' };

function offlineOutreach(kind, p, intent, target) {
  const proj = p.projects[0];
  const proof = proj ? `I built ${proj.title}${proj.impact ? ` (${proj.impact})` : ''}` : `I work with ${p.skills.slice(0, 3).map((s) => s.name).join(', ')}`;
  const who = p.name || 'a student';
  const role = target || 'an internship or entry-level role';
  if (kind === 'alumni') return { subject: '', message: `Hi, I'm ${who}, ${p.education || 'a student'}. ${proof}. I'd value your advice on ${role}. Would you be open to connecting?`.slice(0, 300) };
  if (kind === 'referral') return { subject: '', message: `Hi, I'm ${who}${p.education ? `, ${p.education}` : ''}. I'm applying for ${role}. ${proof}, and I work with ${p.skills.slice(0, 4).map((s) => s.name).join(', ')}. If you think I'd be a fit, would you be willing to refer me? I can send my resume and a two-line summary to make it easy. Thank you for considering it.` };
  return { subject: `Application: ${role} – ${who}`, message: `Dear Hiring Team,\n\nI'm ${who}${p.education ? `, ${p.education}` : ''}, and I'm interested in ${role}. ${proof}. I work with ${p.skills.slice(0, 4).map((s) => s.name).join(', ')}.${intent ? `\n\n${intent}` : ''}\n\nI've attached my resume. Could we set up a short call to discuss whether I'd be a fit?\n\nThank you,\n${who}` };
}

export async function writeOutreach(body) {
  const kind = Object.hasOwn(OUTREACH, body?.kind) ? body.kind : 'recruiter';
  const p = sanitizeProfile(body.profile);
  const intent = redactPII(str(body.intent, 1500)).text;
  const target = redactPII(str(body.target, 120)).text;
  const res = await chatJSON({
    system: `${OUT_PROMPT}\nLength: ${LIMITS[kind]}.`,
    user: JSON.stringify({ kind: OUTREACH[kind].label, target_role_or_company: target, what_the_student_wants: intent, profile: brief(p) }),
    maxTokens: 600,
    fallback: () => offlineOutreach(kind, p, intent, target),
  });
  let message = str(res.data?.message, 2000);
  let subject = kind === 'recruiter' ? str(res.data?.subject, 140) : '';
  let src = { provider: res.provider, model: res.model, receipt: res.receipt };
  if (!message) { ({ message, subject } = offlineOutreach(kind, p, intent, target)); src = { provider: 'offline', model: 'rules', receipt: null }; }
  if (kind === 'alumni') message = message.slice(0, 300);
  return { ...src, kind, subject, message };
}
