// Placement cell view: students opt in with a class code and share ANONYMOUS
// practice numbers (no names, no answers, no profile). A placement officer sees
// class-level averages only, and nothing until at least MIN_GROUP students join,
// so no single student's numbers can be read off.
// Kept in server memory: it resets when the server restarts (fine for a demo,
// a real deployment would use a database).
import { HttpError, clampInt } from './security.js';

export const MIN_GROUP = 3;
const TTL = 30 * 86_400_000;
const MAX_CODES = 500;
const MAX_MEMBERS = 400;
const ROUNDS = ['aptitude', 'interview', 'gd', 'coding', 'hr'];
const SECTIONS = ['quant', 'logical', 'verbal'];
const cells = new Map(); // code -> Map(member -> { at, stats })

export function cleanCode(c) {
  const code = String(c || '').toUpperCase().replace(/\s+/g, '-');
  if (!/^[A-Z0-9][A-Z0-9-]{3,23}$/.test(code)) throw new HttpError(400, 'Class codes are 4 to 24 letters, digits or dashes, like NITR-CSE-2027');
  return code;
}
const cleanMember = (m) => {
  if (!/^[a-f0-9-]{16,40}$/i.test(String(m || ''))) throw new HttpError(400, 'Bad member id');
  return String(m).toLowerCase();
};
// Only numbers 0-100 (or null) survive; anything else is dropped.
const pct = (v) => (v == null || v === '' ? null : clampInt(v, 0, 100, null));
function cleanStats(s = {}) {
  const out = { rounds: {}, sections: {}, streak: clampInt(s.streak, 0, 3650, 0), active7: clampInt(s.active7, 0, 7, 0) };
  for (const r of ROUNDS) out.rounds[r] = pct(s.rounds?.[r]);
  for (const k of SECTIONS) out.sections[k] = pct(s.sections?.[k]);
  return out;
}
function sweep() {
  const now = Date.now();
  for (const [code, m] of cells) {
    for (const [id, v] of m) if (now - v.at > TTL) m.delete(id);
    if (!m.size) cells.delete(code);
  }
}

export function joinCell(body) {
  sweep();
  const code = cleanCode(body?.code);
  const member = cleanMember(body?.member);
  if (!cells.has(code) && cells.size >= MAX_CODES) throw new HttpError(503, 'Too many classes right now, try later');
  const m = cells.get(code) || new Map();
  if (!m.has(member) && m.size >= MAX_MEMBERS) throw new HttpError(503, 'This class is full');
  m.set(member, { at: Date.now(), stats: cleanStats(body?.stats) });
  cells.set(code, m);
  return { code, students: m.size, visible: m.size >= MIN_GROUP };
}

export function leaveCell(body) {
  const code = cleanCode(body?.code);
  const member = cleanMember(body?.member);
  cells.get(code)?.delete(member);
  if (!cells.get(code)?.size) cells.delete(code);
  return { ok: true };
}

const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
export function cellReport(codeIn) {
  sweep();
  const code = cleanCode(codeIn);
  const rows = [...(cells.get(code)?.values() || [])].map((v) => v.stats);
  if (rows.length < MIN_GROUP) return { code, students: rows.length, ready: false, minGroup: MIN_GROUP };
  const rounds = Object.fromEntries(ROUNDS.map((r) => {
    const xs = rows.map((s) => s.rounds[r]).filter((v) => v != null);
    return [r, { avg: avg(xs), tried: xs.length }];
  }));
  const sections = Object.fromEntries(SECTIONS.map((k) => {
    const xs = rows.map((s) => s.sections[k]).filter((v) => v != null);
    return [k, { avg: avg(xs), tried: xs.length }];
  }));
  const ranked = (o) => Object.entries(o).filter(([, v]) => v.avg != null && v.tried >= MIN_GROUP).sort((a, b) => a[1].avg - b[1].avg);
  return {
    code, students: rows.length, ready: true, minGroup: MIN_GROUP,
    activeThisWeek: rows.filter((s) => s.active7 > 0).length,
    medianStreak: rows.map((s) => s.streak).sort((a, b) => a - b)[Math.floor(rows.length / 2)],
    rounds, sections,
    weakestRound: ranked(rounds)[0]?.[0] || null,
    weakestSection: ranked(sections)[0]?.[0] || null,
  };
}
export const _resetCells = () => cells.clear();
