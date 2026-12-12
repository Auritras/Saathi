// Records the microphone straight to 16 kHz mono 16-bit WAV, which Gnani Prisma accepts
// (browser MediaRecorder gives WebM, which it does not).
// silenceMs: once the speaker has started, stop after this much quiet (hands-free mode).
export async function startRecording({ maxSeconds = 30, onLevel, onAutoStop, silenceMs = 0 } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  let voiced = false;
  let quietSince = 0;
  proc.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(d));
    let sum = 0;
    for (let i = 0; i < d.length; i += 16) sum += d[i] * d[i];
    const level = Math.min(1, Math.sqrt(sum / (d.length / 16)) * 4);
    onLevel?.(level);
    if (!silenceMs || stopped) return;
    if (level > 0.15) { voiced = true; quietSince = 0; }
    else if (voiced && level < 0.06) {
      quietSince ||= performance.now();
      if (performance.now() - quietSince > silenceMs) onAutoStop?.(stop());
    }
  };
  source.connect(proc);
  proc.connect(ctx.destination);

  let stopped = null;
  const stop = () => {
    if (stopped) return stopped;
    clearTimeout(timer);
    proc.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    const rate = ctx.sampleRate;
    stopped = ctx.close().then(() => encodeWav(downsample(merge(chunks), rate, 16000), 16000));
    return stopped;
  };
  const timer = setTimeout(() => onAutoStop?.(stop()), maxSeconds * 1000);
  return { stop };
}

function merge(chunks) {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

function downsample(buf, from, to) {
  if (from === to) return buf;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(buf.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(buf.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += buf[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

function encodeWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const w = (o, s) => [...s].forEach((ch, i) => view.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  w(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view], { type: 'audio/wav' });
}
