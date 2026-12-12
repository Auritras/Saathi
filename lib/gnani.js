// Gnani.ai Vachana APIs: Prisma (speech-to-text) and Timbre (text-to-speech).
// Docs: https://docs.gnani.ai   Base: https://api.vachana.ai   Auth: X-API-Key-ID
import { HttpError } from './security.js';

const base = () => process.env.GNANI_BASE_URL || 'https://api.vachana.ai';
const key = () => process.env.GNANI_API_KEY;

export const STT_LANGS = new Set([
  'indic-auto', 'en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'pa-IN', 'ta-IN', 'te-IN',
]);

export function gnaniConfigured() {
  return { stt: Boolean(key()), tts: Boolean(key()) };
}

// Vachana allows one active request per key: serialise our calls.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export function speechToText(wav, lang = 'indic-auto') {
  return serial(async () => {
    const form = new FormData();
    form.append('audio_file', new Blob([wav], { type: 'audio/wav' }), 'clip.wav');
    form.append('model', 'prisma-v3.0');
    form.append('language_code', STT_LANGS.has(lang) ? lang : 'indic-auto');
    const r = await fetch(`${base()}/stt/v3`, {
      method: 'POST',
      headers: { 'X-API-Key-ID': key() },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) {
      console.warn('[gnani stt]', r.status, j?.error?.message || j?.detail?.message || '');
      if (r.status === 429) throw new HttpError(429, 'Voice service is busy, try again in a moment');
      throw new HttpError(502, 'Speech recognition failed');
    }
    return {
      transcript: j.transcript ?? j.output?.literal ?? '',
      language: j.detected_language_code ?? lang,
      provider: 'gnani-prisma',
      model: j.model || 'prisma-v3.0',
    };
  });
}

// Timbre v3.0 voices; every one speaks all ten languages.
export const VOICES = new Set([
  'Anitasingh', 'Chetana', 'Kalpana', 'Lakshmi', 'Lakshmidevi', 'Neelam', 'Priyasharm', 'Rajni', 'Rekha', 'Riyaa',
  'Shivani', 'Shruthi', 'Sneha', 'Sohini', 'Sunaina', 'Swathi', 'Tarika', 'Vasudha',
  'Arko', 'Avinash', 'Devansh', 'Harshad', 'Mahendra', 'Manjunath', 'Nitin', 'Prakash', 'Rahulmehta', 'Rajeev',
  'Rakesh', 'Santosh', 'Shubham', 'Vikramdasu', 'Vinod', 'Yashraj',
]);

export function textToSpeech(text, lang = 'en-IN', voice = '') {
  return serial(async () => {
    const r = await fetch(`${base()}/api/v1/tts/inference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key-ID': key() },
      body: JSON.stringify({
        text: text.slice(0, 2000),
        model: 'timbre-v3.0',
        voice: VOICES.has(voice) ? voice : process.env.GNANI_TTS_VOICE || 'Shivani',
        language: lang,
        audio_config: { sample_rate: 48000, container: 'wav' },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      console.warn('[gnani tts]', r.status, j?.message || j?.error?.message || '');
      throw new HttpError(502, 'Speech synthesis failed');
    }
    return { audio: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || 'audio/wav' };
  });
}
