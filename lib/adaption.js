// Adaption Labs, Adaptive Data REST API.
// Docs: https://docs.adaptionlabs.ai   Base: https://api.prod.adaptionlabs.ai   Auth: Bearer pt_live_...
//
// Flow used here: create dataset -> PUT JSONL to the presigned URL -> complete
// upload -> wait for ingestion -> ask for a credit estimate (free). Running the
// adaptation spends credits, so it is a separate, explicit call.
import { createHash } from 'node:crypto';
import { HttpError, redactPII } from './security.js';
import { sanitizeHistory } from './career.js';

const BASE = 'https://api.prod.adaptionlabs.ai/api/v1';
const key = () => process.env.ADAPTION_API_KEY || process.env.ADAPTATION_API_KEY;
const MAPPING = { prompt: 'instruction', completion: 'output', context: ['context'] };
const MAX_ROWS = 200;

export const adaptionConfigured = () => Boolean(key());
// A run spends the key owner's credits. Allowed on a local server; on a public
// deployment only when ADAPTION_ALLOW_RUN=1 says so.
export function adaptionRunAllowed() {
  const flag = process.env.ADAPTION_ALLOW_RUN;
  if (flag === '1') return true;
  if (flag === '0') return false;
  return ['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1');
}
export const validDatasetId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(id);

async function call(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${key()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.warn('[adaption]', method, path.replace(/datasets\/[^/]+/, 'datasets/:id'), r.status, j?.code || '', j?.message || '');
    if (r.status === 402) throw new HttpError(402, 'Not enough Adaption credits for this run');
    if (r.status === 429) throw new HttpError(429, 'Adaption is busy, try again in a moment');
    throw new HttpError(502, 'Adaption request failed');
  }
  return j;
}

// Interview turns -> instruction/output rows. Answers are redacted here, on the
// server, whatever the browser already did.
export function interviewRows(history) {
  return sanitizeHistory(history)
    .filter((t) => t.q && t.a)
    .map((t) => ({
      instruction: t.q,
      output: redactPII(t.a).text,
      context: `Campus placement interview for an Indian student, difficulty ${t.difficulty}/5, coach score ${t.score}/10.`,
    }));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function uploadInterviewDataset(history) {
  if (!adaptionConfigured()) throw new HttpError(503, 'Adaption is not configured');
  const rows = interviewRows(history);
  if (rows.length < 2) throw new HttpError(400, 'Answer at least two interview questions first');
  const file = Buffer.from(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

  const name = `saathi-interview-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jsonl`;
  const ds = await call('POST', '/datasets', { source: { type: 'file', name, file_format: 'jsonl' } });
  const up = ds.upload_instructions;
  if (!ds.dataset_id || !up?.url) throw new HttpError(502, 'Adaption did not return an upload URL');

  const put = await fetch(up.url, { method: up.method || 'PUT', body: file, signal: AbortSignal.timeout(30_000) });
  if (!put.ok) {
    console.warn('[adaption] upload PUT', put.status);
    throw new HttpError(502, 'Upload to Adaption failed');
  }
  await call('POST', `/datasets/${ds.dataset_id}/upload/complete`, {
    file_size_bytes: file.length,
    sha256: createHash('sha256').update(file).digest('hex'),
  });

  // Ingestion is usually quick for a few rows; give it ~20 s before answering.
  let st = null;
  for (let i = 0; i < 10; i++) {
    st = await call('GET', `/datasets/${ds.dataset_id}/status`);
    if (st.status === 'failed' || st.status === 'awaiting_input' || st.row_count != null) break;
    await sleep(2000);
  }
  const out = { dataset_id: ds.dataset_id, name, rows: rows.length, status: st?.status || 'processing', estimate: null };
  if (st?.status === 'failed') return { ...out, error_message: st.error_data?.message || 'Ingestion failed' };
  if (st?.status === 'awaiting_input' || st?.row_count != null) out.estimate = await estimate(ds.dataset_id, st.row_count ?? rows.length);
  return out;
}

const adaptBody = (est, rows) => ({
  column_mapping: MAPPING,
  recipe_specification: { recipes: { prompt_rephrase: true, deduplication: true, reasoning_traces: false } },
  job_specification: { max_rows: Math.max(1, Math.min(MAX_ROWS, rows)) },
  brand_controls: { length: 'concise', hallucination_mitigation: true },
  estimate: est,
});

async function rowCount(id) {
  const s = await call('GET', `/datasets/${id}/status`);
  if (!s.row_count) throw new HttpError(409, 'Dataset is still being processed, try again shortly');
  return s.row_count;
}

export async function estimate(id, rows) {
  if (!validDatasetId(id)) throw new HttpError(400, 'Bad dataset id');
  const e = await call('POST', `/datasets/${id}/adapt`, adaptBody(true, rows ?? await rowCount(id)));
  return { credits: e.estimatedCreditsConsumed ?? null, minutes: e.estimatedMinutes ?? null };
}

// Spends Adaption credits.
export async function runAdaptation(id) {
  if (!adaptionConfigured()) throw new HttpError(503, 'Adaption is not configured');
  if (!adaptionRunAllowed()) throw new HttpError(403, 'Running Adaption is turned off on this public server');
  if (!validDatasetId(id)) throw new HttpError(400, 'Bad dataset id');
  const body = adaptBody(false, await rowCount(id));
  body.job_specification.idempotency_key = `saathi-${id}`;
  const r = await call('POST', `/datasets/${id}/adapt`, body);
  return { dataset_id: r.dataset_id || id, run_id: r.run_id, minutes: r.estimatedMinutes ?? null, credits: r.estimatedCreditsConsumed ?? null };
}

export async function datasetStatus(id) {
  if (!adaptionConfigured()) throw new HttpError(503, 'Adaption is not configured');
  if (!validDatasetId(id)) throw new HttpError(400, 'Bad dataset id');
  const s = await call('GET', `/datasets/${id}/status`);
  const out = { dataset_id: id, status: s.status, rows: s.row_count ?? null, percent: s.progress?.percent ?? null, quality: null };
  if (s.status === 'succeeded') {
    const ev = await call('GET', `/datasets/${id}/evaluation`).catch(() => null);
    if (ev?.quality) out.quality = { before: ev.quality.grade_before, after: ev.quality.grade_after, improvement: ev.quality.improvement_percent };
  }
  return out;
}
