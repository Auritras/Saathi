// Security primitives. Saathi has zero npm dependencies on purpose:
// nothing to audit in node_modules, no supply-chain surface (ArgosX "Most Secure Build").

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function securityHeaders(res) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "media-src 'self' blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(), payment=()');
  if (process.env.HTTPS === '1') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

// Fixed-window rate limiter, in memory, keyed by IP + bucket name.
const buckets = new Map();
export function rateLimit(key, limit, windowMs = 60_000) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now - b.start > windowMs) {
    b = { start: now, count: 0, windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  return b.count <= limit;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.start > b.windowMs) buckets.delete(k);
}, 60_000).unref();

export function clientIp(req) {
  // Behind exactly one proxy (Render, Railway, nginx), the proxy APPENDS the real client
  // address, so take the last entry. The first one is whatever the client claimed.
  if (process.env.TRUST_PROXY === '1') {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean).at(-1);
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || 'unknown';
}

// Reject cross-site POSTs (CSRF) when the browser tells us the origin.
export function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host;
  try {
    host = new URL(origin).host;
  } catch {
    throw new HttpError(403, 'Bad origin');
  }
  if (host !== req.headers.host) throw new HttpError(403, 'Cross-origin request blocked');
}

export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > max) return reject(new HttpError(413, 'Payload too large'));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new HttpError(413, 'Payload too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJSON(req, max = 64_000) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    throw new HttpError(415, 'Expected application/json');
  }
  const buf = await readBody(req, max);
  let v;
  try {
    v = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Invalid JSON');
  return v;
}

// --- input coercion ---------------------------------------------------------
export const str = (v, max) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
export const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
export const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

// --- PII redaction ----------------------------------------------------------
// Runs on our server BEFORE any text leaves for an LLM provider.
// Prune adds a second, gateway-level PII block on top of this.
const PII = [
  ['EMAIL', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
  ['AADHAAR', /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g],
  ['PHONE', /(?:\+?91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g],
  ['PAN', /\b[A-Z]{5}\d{4}[A-Z]\b/g],
];
export function redactPII(text) {
  const found = {};
  let out = String(text || '');
  for (const [label, re] of PII) {
    out = out.replace(re, () => {
      found[label] = (found[label] || 0) + 1;
      return `[${label}]`;
    });
  }
  return { text: out, found };
}
