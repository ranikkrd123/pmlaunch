// The browser's side of a live conversation: microphone, loudspeaker and the connection to our server.
import { api, errorInfo, openStream } from './api.js';

const MIC_ERRORS = {
  NotAllowedError: 'The microphone is blocked. Allow it for this site in the settings of your browser, then try again.',
  NotFoundError: 'No microphone was found. Connect one, then try again.',
  NotReadableError: 'Another app is using the microphone. Close it, then try again.',
};
const wait = (ms) => new Promise((next) => { setTimeout(next, ms); });
const MAX_WAITING = 30; // 3 seconds of sound; older sound is dropped when the internet is slow

/** Call this directly from a tap: browsers only allow sound and microphone then. */
export async function openMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw Object.assign(new Error('This browser cannot use the microphone here. Open the app over HTTPS in a current Chrome, Edge or Safari.'), { mic: true });
  const context = new AudioContext();
  try {
    context.resume();
    // Echo cancelling matters: without it the coach hears itself from the loudspeaker.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    await context.audioWorklet.addModule('/mic-worklet.js');
    return { context, stream };
  } catch (e) {
    context.close();
    throw Object.assign(new Error(MIC_ERRORS[e.name] ?? 'The microphone could not be started. Try again.', { cause: e }), { mic: true });
  }
}
export const closeMicrophone = ({ context, stream }) => { stream.getTracks().forEach((t) => t.stop()); if (context.state !== 'closed') context.close(); };

/** on(event) gets the events of the server plus: mic {level}, speaking {on}, offline, micLost */
export function converse({ id, microphone, on }) {
  const { context, stream } = microphone;
  const url = `/student/ai/coach/sessions/${id}`;
  const abort = new AbortController();
  let stopped = false; let muted = false; let sending = false; let waiting = [];
  let playAt = 0; let speaking = false; const playing = new Set();

  // ---- loudspeaker ----
  const setSpeaking = (now) => { if (now !== speaking) { speaking = now; on({ t: 'speaking', on: now }); } };
  function play({ data, rate }) {
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const pcm = new Int16Array(raw.buffer, 0, raw.length >> 1);
    if (!pcm.length || context.state === 'closed') return;
    const buffer = context.createBuffer(1, pcm.length, rate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i += 1) channel[i] = pcm[i] / 0x8000;
    const source = context.createBufferSource();
    source.buffer = buffer; source.connect(context.destination);
    playAt = Math.max(playAt, context.currentTime + 0.06);
    source.start(playAt); playAt += buffer.duration;
    playing.add(source); setSpeaking(true);
    source.onended = () => { playing.delete(source); if (!playing.size) setSpeaking(false); };
  }
  const silence = () => { for (const s of playing) { s.onended = null; s.stop(); } playing.clear(); playAt = 0; setSpeaking(false); };

  // ---- microphone ----
  async function send() {
    if (sending) return;
    sending = true;
    while (waiting.length && !stopped) {
      const body = new Blob(waiting); waiting = [];
      try { await api.post(`${url}/audio`, body, { headers: { 'Content-Type': 'application/octet-stream' }, signal: abort.signal, timeout: 10_000 }); } catch (e) {
        if (errorInfo(e).code === 'SESSION_ENDED') break; // the other connection tells why
        await wait(500);
      }
    }
    sending = false;
  }
  const source = context.createMediaStreamSource(stream);
  const mic = new AudioWorkletNode(context, 'mic', { numberOfOutputs: 0 });
  source.connect(mic);
  mic.port.onmessage = ({ data: { pcm, level } }) => {
    if (stopped) return;
    on({ t: 'mic', level: muted ? 0 : level });
    // While muted, silence is sent: the coach then knows that the student has stopped talking.
    waiting.push(muted ? new ArrayBuffer(pcm.byteLength) : pcm);
    if (waiting.length > MAX_WAITING) waiting = waiting.slice(-MAX_WAITING);
    send();
  };
  stream.getTracks()[0].onended = () => !stopped && on({ t: 'micLost' });

  // ---- events of the server ----
  async function listen() {
    for (let failures = 0; !stopped;) {
      try {
        const reader = (await openStream(`${url}/live`, abort.signal)).pipeThrough(new TextDecoderStream()).getReader();
        for (let rest = ''; ;) {
          const { value, done } = await reader.read();
          if (done) break;
          failures = 0;
          const lines = (rest + value).split('\n'); rest = lines.pop();
          for (const line of lines) {
            const event = JSON.parse(line);
            if (event.t === 'audio') play(event); else { if (event.t === 'interrupted') silence(); on(event); }
            if (event.t === 'ended' || event.t === 'replaced') { stop(); return; }
          }
        }
      } catch (e) {
        if (stopped) return;
        if (e.code === 'SESSION_ENDED') { on({ t: 'ended', reason: 'gone' }); stop(); return; }
      }
      if (stopped) return;
      failures += 1; silence();
      if (failures > 8) { on({ t: 'ended', reason: 'offline' }); stop(); return; }
      on({ t: 'offline' });
      await wait(Math.min(4000, 500 * failures));
    }
  }
  function stop() { if (stopped) return; stopped = true; abort.abort(); silence(); mic.port.onmessage = null; closeMicrophone(microphone); }
  listen();
  return { stop, mute(value) { muted = value; if (value) on({ t: 'mic', level: 0 }); } };
}
