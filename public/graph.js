// Radial skill graph: you -> skill areas -> skills -> projects that prove them.
const NS = 'http://www.w3.org/2000/svg';
export const CAT_COLORS = {
  Programming: '#1f6f6b',
  Web: '#2f6fb0',
  'AI & Data': '#b5562b',
  'Cloud & DevOps': '#5b6b2e',
  Mobile: '#7a4fa0',
  Design: '#b33f6e',
  Security: '#8a2f2f',
  'Core CS': '#3d5a80',
  Business: '#a5772a',
  'Soft skills': '#4f7d55',
  Other: '#6b6459',
};

const el = (tag, attrs, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};

export function renderSkillGraph(svg, profile) {
  svg.replaceChildren();
  const W = 720, H = 520, cx = W / 2, cy = H / 2;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const skills = profile.skills.slice(0, 28);
  if (!skills.length) return;

  const cats = [...new Set(skills.map((s) => s.category))];
  const edges = el('g', { class: 'edges' });
  const nodes = el('g', { class: 'nodes' });
  svg.append(edges, nodes);

  const catPos = new Map();
  const skillPos = new Map();
  const total = skills.length;
  let idx = 0;
  cats.forEach((cat) => {
    const members = skills.filter((s) => s.category === cat);
    const start = (idx / total) * Math.PI * 2 - Math.PI / 2;
    const end = ((idx + members.length) / total) * Math.PI * 2 - Math.PI / 2;
    const mid = (start + end) / 2;
    const cp = { x: cx + Math.cos(mid) * 105, y: cy + Math.sin(mid) * 105 };
    catPos.set(cat, cp);
    edges.append(el('line', { x1: cx, y1: cy, x2: cp.x, y2: cp.y, class: 'edge edge-cat' }));
    members.forEach((s, i) => {
      const a = start + ((i + 0.5) / members.length) * (end - start);
      const r = 205 + (i % 2) * 18;
      const p = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a };
      skillPos.set(s.name, p);
      edges.append(el('line', { x1: cp.x, y1: cp.y, x2: p.x, y2: p.y, class: 'edge' }));
    });
    idx += members.length;
  });

  // Project links: a dashed arc between skills used together.
  for (const proj of profile.projects) {
    const ps = proj.skills.map((n) => skillPos.get(n)).filter(Boolean);
    for (let i = 1; i < ps.length; i++) {
      edges.append(el('path', {
        d: `M${ps[i - 1].x},${ps[i - 1].y} Q${cx},${cy} ${ps[i].x},${ps[i].y}`,
        class: 'edge edge-project',
      }));
    }
  }

  const first = (profile.name || 'You').split(' ')[0];
  nodes.append(el('circle', { cx, cy, r: 42, class: 'node-me' }));
  nodes.append(el('text', { x: cx, y: cy + 5, class: 'label-me', 'text-anchor': 'middle', ...(first.length > 8 ? { textLength: 70, lengthAdjust: 'spacingAndGlyphs' } : {}) }, first.slice(0, 14)));

  for (const [cat, p] of catPos) {
    nodes.append(el('circle', { cx: p.x, cy: p.y, r: 9, fill: CAT_COLORS[cat] || CAT_COLORS.Other }));
    nodes.append(el('text', { x: p.x, y: p.y - 14, class: 'label-cat', 'text-anchor': 'middle' }, cat));
  }
  for (const s of skills) {
    const p = skillPos.get(s.name);
    const g = el('g', { class: 'skill-node' });
    g.append(el('title', {}, `${s.name} · level ${s.level}/5${s.evidence ? ' · ' + s.evidence : ''}`));
    g.append(el('circle', { cx: p.x, cy: p.y, r: 4 + s.level * 2.2, fill: CAT_COLORS[s.category] || CAT_COLORS.Other }));
    const right = Math.cos(p.a) >= 0;
    g.append(el('text', {
      x: p.x + (right ? 1 : -1) * (10 + s.level * 2.2),
      y: p.y + 4,
      'text-anchor': right ? 'start' : 'end',
      class: 'label-skill',
    }, s.name));
    nodes.append(g);
  }
}
