// Teammate matcher: finds people whose skills COMPLEMENT yours, then drafts a
// team charter laid out as Teamski channels (one AI agent per channel).
import { chatJSON } from './llm.js';
import { canonicalSkill } from './skills.js';
import { sanitizeProfile } from './career.js';
import { str, arr, redactPII } from './security.js';

const TTL = 6 * 3600_000;
const MAX = 500;
const pool = new Map(); // id -> { id, name, skills:[{name,category}], idea, demo, at }

const DEMO = [
  ['Ananya', ['Figma', 'UI/UX', 'React'], 'accessible apps for government services'],
  ['Rohit', ['Python', 'Machine Learning', 'PyTorch', 'NLP'], 'Odia language AI tools'],
  ['Sneha', ['Node.js', 'PostgreSQL', 'Docker', 'AWS'], 'scalable backends for small businesses'],
  ['Arjun', ['Flutter', 'Android', 'Firebase'], 'offline-first apps for rural users'],
  ['Priyanka', ['Cybersecurity', 'Linux', 'Networking'], 'secure fintech for first-time users'],
  ['Kabir', ['Public Speaking', 'Product Management', 'Excel'], 'edtech for tier-3 colleges'],
];
for (const [name, skills, idea] of DEMO) {
  const id = `demo-${name.toLowerCase()}`;
  pool.set(id, { id, name: `${name} (demo)`, skills: skills.map((s) => canonicalSkill(s)).filter(Boolean), idea, demo: true, at: Infinity });
}

const ID_RE = /^[a-f0-9-]{36}$/;
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) || []);

export function scoreCandidate(me, other) {
  const myNames = new Set(me.skills.map((s) => s.name.toLowerCase()));
  const myCats = new Set(me.skills.map((s) => s.category));
  const newCats = [...new Set(other.skills.map((s) => s.category))].filter((c) => !myCats.has(c) && c !== 'Other');
  const newSkills = other.skills.filter((s) => !myNames.has(s.name.toLowerCase()));
  const shared = [...words(me.idea)].filter((w) => words(other.idea).has(w));
  const score = newCats.length * 3 + Math.min(4, newSkills.length) + (shared.length ? 2 : 0);
  return { score, newCats, newSkills: newSkills.map((s) => s.name), shared };
}

function offlineCharter(me, mates, idea) {
  const all = [me, ...mates];
  const roleFor = (m) => {
    const cats = new Set(m.skills.map((s) => s.category));
    if (cats.has('Design')) return ['Design lead', 'user flows, UI, demo polish'];
    if (cats.has('AI & Data')) return ['AI lead', 'models, prompts, evaluation'];
    if (cats.has('Mobile')) return ['Mobile lead', 'app build and device testing'];
    if (cats.has('Security')) return ['Security lead', 'threat model, secrets, ArgosX scan'];
    if (cats.has('Business') || cats.has('Soft skills')) return ['Product & pitch', 'scope, user interviews, final pitch'];
    if (cats.has('Cloud & DevOps')) return ['Backend & infra', 'APIs, data, deployment'];
    return ['Full-stack builder', 'features end to end'];
  };
  return {
    team_name: `Team ${idea.split(/\s+/)[0] || 'Saathi'}`.slice(0, 40),
    pitch: `A team of ${all.length} building: ${idea}.`,
    roles: all.map((m) => {
      const [role, owns] = roleFor(m);
      return { member: m.name, role, owns };
    }),
    plan: [
      { window: 'Hours 0-3', goal: 'Agree on the user, the problem and one demo path. Cut everything else.' },
      { window: 'Hours 3-18', goal: 'Build the demo path end to end, ugly is fine.' },
      { window: 'Hours 18-28', goal: 'Integrate sponsor APIs, fix the top 5 bugs, run a security scan.' },
      { window: 'Hours 28-36', goal: 'Polish, record the demo video, write the README, submit early.' },
    ],
    channels: [
      { name: '#build', purpose: 'Daily standups and blockers', agent_task: 'Summarise blockers every 6 hours and tag the owner.' },
      { name: '#research', purpose: 'Users, competitors, sponsor docs', agent_task: 'Pull sponsor API docs and answer integration questions.' },
      { name: '#pitch', purpose: 'Deck, demo script, video', agent_task: 'Draft the 2-minute demo script from the README.' },
    ],
  };
}

const CHARTER_PROMPT = `You organise hackathon teams. Given members (with skills) and an idea, reply ONLY JSON:
{"team_name":"","pitch":"one sentence","roles":[{"member":"","role":"","owns":""}],
 "plan":[{"window":"Hours 0-3","goal":""}],
 "channels":[{"name":"#channel","purpose":"","agent_task":"what an AI agent in this Teamski channel should do"}]}
36-hour online hackathon. 3-5 channels, 4 plan windows. Be concrete.`;

export async function matchTeam(body) {
  const now = Date.now();
  for (const [k, v] of pool) if (now - v.at > TTL) pool.delete(k);

  const profile = sanitizeProfile(body.profile);
  if (!profile.skills.length) return { error: 'Build your profile first so Saathi knows your skills.' };
  const idea = redactPII(str(body.idea, 200)).text || 'an AI product for Odisha';
  const me = {
    id: ID_RE.test(String(body.memberId)) ? body.memberId : null,
    name: (profile.name.split(/\s+/)[0] || 'You').slice(0, 30),
    skills: profile.skills.map(({ name, category }) => ({ name, category })),
    idea,
  };

  // Opt-in only. We keep first name + skills + idea, nothing else, for 6 hours.
  if (body.consent === true && me.id) {
    if (pool.size >= MAX) pool.delete(pool.keys().next().value);
    pool.set(me.id, { ...me, demo: false, at: now });
  }

  const matches = [...pool.values()]
    .filter((m) => m.id !== me.id)
    .map((m) => ({ m, ...scoreCandidate(me, m) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ m, score, newCats, newSkills, shared }) => ({
      name: m.name,
      demo: m.demo,
      skills: m.skills.map((s) => s.name),
      idea: m.idea,
      score,
      reason: newCats.length
        ? `Covers ${newCats.join(', ')}: areas your profile does not have yet.`
        : `Adds ${newSkills.slice(0, 3).join(', ')}.`,
      sharedInterest: shared.length > 0,
    }));

  const mates = matches.map((x) => ({ name: x.name, skills: x.skills.map((n) => canonicalSkill(n) || { name: n, category: 'Other' }) }));
  const res = await chatJSON({
    system: CHARTER_PROMPT,
    user: JSON.stringify({ idea, members: [me, ...mates].map((m) => ({ name: m.name, skills: m.skills.map((s) => s.name) })) }),
    fallback: () => offlineCharter(me, mates, idea),
  });
  const c = res.data || {};
  const charter = {
    teamName: str(c.team_name, 60),
    pitch: str(c.pitch, 300),
    roles: arr(c.roles, 6).map((r) => ({ member: str(r?.member, 40), role: str(r?.role, 60), owns: str(r?.owns, 160) })),
    plan: arr(c.plan, 6).map((p) => ({ window: str(p?.window, 40), goal: str(p?.goal, 240) })),
    channels: arr(c.channels, 6).map((ch) => ({ name: str(ch?.name, 40), purpose: str(ch?.purpose, 160), agentTask: str(ch?.agent_task, 240) })),
  };
  return { matches, charter, pooled: body.consent === true && Boolean(me.id), provider: res.provider, model: res.model, receipt: res.receipt };
}
