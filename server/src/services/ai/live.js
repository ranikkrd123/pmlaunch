// One live voice connection to the Gemini Live API. It hides reconnecting, and reports plain events to the coach.
import { WebSocket } from 'ws';
import { env } from '../../config/env.js';
import { AiError } from './errors.js';

const READY_WITHIN = 15_000;
const RETRIES = env.isTest ? [10, 20, 40] : [500, 1500, 4000];
const address = () => `${env.GEMINI_API_URL.replace(/^http/, 'ws')}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

// Only our own error codes leave this file: the address contains the key.
function codeFor(close, reason) {
  if (/quota|RESOURCE_EXHAUSTED|rate limit|billing/i.test(reason)) return 'QUOTA';
  if (/API key|API_KEY|PERMISSION_DENIED|UNAUTHENTICATED/i.test(reason)) return 'BAD_KEY';
  if (/not found|not supported/i.test(reason)) return 'NO_MODEL';
  return close === 1007 || close === 1008 ? 'REJECTED' : 'UNAVAILABLE';
}
const fromHttp = (status) => (status === 429 ? 'QUOTA' : status === 401 || status === 403 ? 'BAD_KEY' : status === 404 ? 'NO_MODEL' : 'UNAVAILABLE');

/**
 * on(event): ready, reconnecting, audio {data, rate}, text {role, text}, interrupted, turn, usage {counts}, closed {error}
 * systemFor(reconnected) returns the instructions; `hello(reconnected)` the text that makes the coach speak.
 * greet() starts the talking: the caller waits with it until somebody listens.
 */
export function openLive({ systemFor, hello, on }) {
  let ws = null; let handle = null; let done = false; let ready = false; let everReady = false; let failures = 0; let retryTimer = null; let greeted = false;

  const send = (message) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); };
  function stop(error) {
    if (done) return;
    done = true; ready = false; clearTimeout(retryTimer);
    const old = ws; ws = null; old?.close(1000);
    on('closed', { error });
  }
  function lost(code, status) {
    if (done) return;
    ready = false;
    const fatal = ['BAD_KEY', 'NO_MODEL', 'QUOTA'].includes(code) || (!everReady && code === 'REJECTED');
    if (fatal || failures >= RETRIES.length) { stop(new AiError(code, { status })); return; }
    if (code === 'REJECTED') handle = null; // an expired handle must not be used again
    if (everReady) on('reconnecting');
    retryTimer = setTimeout(connect, RETRIES[failures]); failures += 1;
  }
  function handleMessage(m) {
    if (m.setupComplete) {
      const again = everReady; const resumed = Boolean(again && handle);
      ready = true; everReady = true;
      on('ready', { again });
      if (greeted && !resumed) send({ realtimeInput: { text: hello(again) } });
      return;
    }
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) handle = m.sessionResumptionUpdate.newHandle;
    if (m.usageMetadata) on('usage', m.usageMetadata);
    const c = m.serverContent;
    if (c) {
      failures = 0;
      if (c.interrupted) on('interrupted');
      if (c.inputTranscription?.text) on('text', { role: 'student', text: c.inputTranscription.text });
      if (c.outputTranscription?.text) on('text', { role: 'coach', text: c.outputTranscription.text });
      for (const p of c.modelTurn?.parts ?? []) if (p.inlineData?.data && /^audio\/pcm/.test(p.inlineData.mimeType ?? 'audio/pcm')) on('audio', { data: p.inlineData.data, rate: Number(/rate=(\d+)/.exec(p.inlineData.mimeType ?? '')?.[1]) || 24_000 });
      if (c.turnComplete) on('turn');
    }
    if (m.goAway) { const old = ws; ws = null; old.close(1000); on('reconnecting'); ready = false; retryTimer = setTimeout(connect, 0); } // Google asks for a new connection from time to time
  }
  function connect() {
    if (done) return;
    const again = everReady;
    const socket = new WebSocket(address(), { handshakeTimeout: READY_WITHIN, maxPayload: 32 * 1024 * 1024 });
    ws = socket;
    let failed = null;
    const guard = setTimeout(() => { failed = ['TIMEOUT']; socket.terminate(); }, READY_WITHIN);
    socket.on('open', () => send({ setup: {
      model: `models/${env.GEMINI_LIVE_MODEL}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: env.GEMINI_LIVE_LANGUAGE, voiceConfig: { prebuiltVoiceConfig: { voiceName: env.GEMINI_LIVE_VOICE } } } },
      systemInstruction: { parts: [{ text: systemFor(again && !handle) }] }, inputAudioTranscription: {}, outputAudioTranscription: {},
      sessionResumption: handle ? { handle } : {}, contextWindowCompression: { slidingWindow: {} },
    } }));
    socket.on('message', (raw) => {
      if (socket !== ws) return;
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.setupComplete) clearTimeout(guard);
      handleMessage(m);
    });
    socket.on('unexpected-response', (_req, res) => { failed = [fromHttp(res.statusCode), res.statusCode]; res.resume(); socket.terminate(); });
    socket.on('error', () => { failed ??= ['UNAVAILABLE']; });
    socket.on('close', (close, reason) => {
      clearTimeout(guard);
      if (socket !== ws) return;
      ws = null;
      lost(...(failed ?? [codeFor(close, String(reason)), close]));
    });
  }
  connect();
  return {
    audio(pcm) { if (ready) send({ realtimeInput: { audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }); },
    greet() { if (!greeted) { greeted = true; send({ realtimeInput: { text: hello(false) } }); } },
    close: () => stop(null),
  };
}
