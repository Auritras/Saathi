// LLM router. Tries providers in LLM_ORDER and falls back to deterministic
// offline rules, so the demo never dies on stage because of a flaky network.
//
//  prune       -> Prune gateway (OpenAI-compatible): caching, cheaper routing,
//                 PII blocking, a signed receipt per response (prune_metadata)
//  featherless -> Featherless serverless open-weight models (OpenAI-compatible)
//  gnani       -> Gnani Evon v3.5, an Indic-first LLM (OpenAI-compatible shape)

const PROVIDERS = {
  prune: () =>
    process.env.PRUNE_API_KEY && {
      name: 'prune',
      url: `${process.env.PRUNE_BASE_URL || 'https://api.withprune.com/v1'}/chat/completions`,
      headers: { Authorization: `Bearer ${process.env.PRUNE_API_KEY}` },
      model: process.env.PRUNE_MODEL || 'gpt-4o-mini',
    },
  featherless: () =>
    process.env.FEATHERLESS_API_KEY && {
      name: 'featherless',
      url: 'https://api.featherless.ai/v1/chat/completions',
      headers: {
        Authorization: `Bearer ${process.env.FEATHERLESS_API_KEY}`,
        'HTTP-Referer': 'https://github.com/hackodisha/saathi',
        'X-Title': 'Saathi',
      },
      model: process.env.FEATHERLESS_MODEL || 'Qwen/Qwen2.5-7B-Instruct',
    },
  gnani: () =>
    process.env.GNANI_API_KEY && {
      name: 'gnani-evon',
      url: `${process.env.GNANI_BASE_URL || 'https://api.vachana.ai'}/v1/chat/completions`,
      headers: { 'X-API-Key-ID': process.env.GNANI_API_KEY },
      model: 'evon-v3.5',
      // Evon reasons before it answers and can spend the whole token budget
      // thinking (content: null). Saathi needs structured JSON, not a trace.
      extra: { reasoning_effort: 'none' },
    },
};

export function llmProviders() {
  const order = (process.env.LLM_ORDER || 'prune,featherless,gnani').split(',').map((s) => s.trim());
  return order.map((k) => PROVIDERS[k]?.()).filter(Boolean);
}

// A provider that fails for account reasons (no credits, no upstream key, bad
// key) is skipped for a while so every request does not pay its latency.
const PARKED_MS = 10 * 60_000;
const parked = new Map(); // name -> { until, reason }

export function providerHealth(name) {
  const p = parked.get(name);
  if (!p || p.until < Date.now()) return { ok: true };
  return { ok: false, reason: p.reason };
}

function accountProblem(status, body) {
  if (status === 402) return 'out of credits';
  if (status === 401 || status === 403) return 'key rejected';
  if (status === 400 && /api key|vault|provider/i.test(body)) return 'upstream provider key missing';
  return null;
}

// One tiny request per provider at startup, so a provider with no credits or
// no upstream key is parked before the first student waits on it.
export async function probeProviders() {
  await Promise.all(llmProviders().map(async (p) => {
    try {
      const r = await fetch(p.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...p.headers },
        body: JSON.stringify({ model: p.model, messages: [{ role: 'user', content: 'ok' }], max_tokens: 1, ...p.extra }),
        signal: AbortSignal.timeout(15_000),
      });
      const reason = r.ok ? null : accountProblem(r.status, await r.text().catch(() => ''));
      if (reason) parked.set(p.name, { until: Date.now() + PARKED_MS, reason });
      console.log(`[llm] ${p.name}: ${r.ok ? 'ok' : `HTTP ${r.status}${reason ? ` (${reason}, skipped for now)` : ''}`}`);
    } catch (e) {
      parked.set(p.name, { until: Date.now() + PARKED_MS, reason: e.name === 'TimeoutError' ? 'not responding' : 'unreachable' });
      console.warn(`[llm] ${p.name} probe failed: ${e.message} (skipped for now)`);
    }
  }));
}

export function parseJSONReply(content) {
  const s = String(content || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    // Models sometimes write a valid object and then keep going ("},"next":{...").
    // Take the first balanced object, ignoring braces inside strings.
    const first = firstObject(s, start);
    try { return first ? JSON.parse(first) : null; } catch { return null; }
  }
}

function firstObject(s, from) {
  let depth = 0, inStr = false, esc = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(from, i + 1);
  }
  return null;
}

// The reply text, from an OpenAI-style reply ("choices") or a Gemini-style one
// ("candidates", which Prune passes through for Gemini models). Gemini's
// thinking parts are skipped.
export function replyText(j) {
  const openai = j?.choices?.[0]?.message?.content;
  if (openai != null) return openai;
  const parts = j?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('') : null;
}

export async function chatJSON({ system, user, fallback, maxTokens = 900, temperature = 0.4 }) {
  for (const p of llmProviders()) {
    if (!providerHealth(p.name).ok) continue;
    try {
      const send = () => fetch(p.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...p.headers },
        body: JSON.stringify({
          model: p.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature,
          max_tokens: maxTokens,
          ...p.extra,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      let r = await send();
      // Brief rate limits (Gnani allows few concurrent calls per key): wait once and retry.
      if (r.status === 429) {
        await new Promise((ok) => setTimeout(ok, 1500));
        r = await send();
      }
      if (!r.ok) {
        const body = await r.text().catch(() => '');
        const reason = accountProblem(r.status, body);
        if (reason) parked.set(p.name, { until: Date.now() + PARKED_MS, reason });
        throw new Error(`HTTP ${r.status}${reason ? ` (${reason}, skipping for 10 min)` : ''}`);
      }
      const j = await r.json();
      const data = parseJSONReply(replyText(j));
      if (!data) throw new Error('reply was not JSON');
      return { data, provider: p.name, model: p.model, receipt: j.prune_metadata ?? null };
    } catch (e) {
      // Log the reason server-side only; never echo provider errors to clients.
      console.warn(`[llm] ${p.name} failed: ${e.message}`);
    }
  }
  return { data: await fallback(), provider: 'offline', model: 'rules', receipt: null };
}
