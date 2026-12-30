// A stand-in for the Gemini API, for tests only. It speaks the documented protocol (HTTP and WebSocket) and checks what it is sent,
// but it has no intelligence: every answer is prepared here. A test with it proves our code, not the quality of Gemini.
import http from 'node:http';
import { WebSocketServer } from 'ws';

export const KEY = 'fake-key-for-tests-only';
const area = (rating, comment) => ({ rating, comment });
export const videoAnswer = (extra = {}) => ({
  speech: 'clear', primaryLanguage: 'English',
  segments: [
    { video: 1, startSeconds: 0, endSeconds: 0.4, language: 'English', text: 'Good morning, my name is Ravi.', unclear: false },
    { video: 1, startSeconds: 0.4, endSeconds: 0.7, language: 'English', text: 'I am work in Pune since three years.', unclear: false },
    { video: 1, startSeconds: 0.7, endSeconds: 90, language: 'Hindi', text: 'मुझे क्रिकेट पसंद है', unclear: false },
  ],
  summary: 'You introduced yourself clearly. Work on verb forms next.',
  areas: {
    grammar: area('developing', 'The verb form after "I" needs practice.'), sentence_formation: area('good', 'Your sentences are complete.'), vocabulary: area('good', 'You use the right everyday words.'),
    fluency: area('good', 'You speak with few pauses.'), pronunciation: area('strong', 'Every word can be understood.'), task_relevance: area('good', 'You said your name and your city.'), delivery: area('good', 'Your pace is easy to follow.'),
  },
  mistakes: [
    { category: 'grammar', original: 'I am work in Pune', corrected: 'I work in Pune', explanation: 'Use the simple present for facts about your life.', source: 2 },
    { category: 'grammar', original: 'since three years', corrected: 'for three years', explanation: 'Use "for" with a length of time.', source: 1 },
    { category: 'grammar', original: 'She go to school', corrected: 'She goes to school', explanation: 'This was never said.', source: 1 },
    { category: 'grammar', original: 'good morning my name is ravi', corrected: 'Good morning, my name is Ravi.', explanation: 'Only commas and capitals.', source: 1 },
  ],
  betterWords: [{ used: 'work in Pune', better: 'am based in Pune', why: 'It sounds natural at work.', example: 'I am based in Pune and work with two teams.' }],
  task: { rating: 'partly_on_task', points: [{ requirement: 'Say your name', covered: 'yes', note: 'You said it at the start.' }, { requirement: 'Say where you are from', covered: 'partly', note: 'You named the city where you work.' }] },
  strengths: ['You greeted the listener.', 'Your voice is easy to follow.'],
  weakAreas: [{ category: 'grammar', weakness: 'Simple present and "for/since"', recommendation: 'Practise facts about your work in the simple present.', practice: 'Say five sentences that start with "I work", then add "for" and a length of time.' }],
  sampleAnswer: 'Good morning, my name is Ravi. I have worked in Pune for three years.', ...extra,
});
export const sessionAnswer = (extra = {}) => ({
  summary: 'You talked about your job and answered in full sentences.',
  areas: { grammar: area('developing', 'Watch the verb form.'), sentence_formation: area('good', 'Most sentences are complete.'), vocabulary: area('good', 'You know common office words.'), fluency: area('good', 'You keep the conversation going.') },
  mistakes: [{ category: 'grammar', original: 'I am work', corrected: 'I work', explanation: 'Use the simple present.', source: 2 }, { category: 'grammar', original: 'I have two dogs', corrected: 'I have two cats', explanation: 'Never said.', source: 2 }],
  strengths: ['You answer the question first.'],
  weakAreas: [{ category: 'grammar', weakness: 'Simple present', recommendation: 'Talk about your daily work.', practice: 'Describe your morning in five sentences.' }, { category: 'pronunciation', weakness: 'x', recommendation: 'x', practice: 'x' }],
  nextTopicKey: 'basics', recommendedLevel: 'intermediate', levelReason: 'You answered every question in full sentences.', ...extra,
});
/** A soft tone as 24 kHz PCM, standing in for the voice. */
export const tone = (seconds, hz = 220) => {
  const pcm = Buffer.alloc(Math.round(seconds * 24_000) * 2);
  for (let i = 0; i < pcm.length / 2; i += 1) pcm.writeInt16LE(Math.round(Math.sin((i / 24_000) * 2 * Math.PI * hz) * 4000 * Math.min(1, i / 1200)), i * 2);
  return pcm;
};

/**
 * state.video, state.report: the prepared answers, or a function (body) => answer
 * state.fail: { status, body, where } makes the next HTTP requests to a path fail; state.raw replaces the text of an answer
 * state.script: what coach and student say, one pair per exchange; state.liveRefuse: HTTP status for new conversations
 */
export async function startFake({ port = 0, heard = 32_000, speech = 0.2 } = {}) {
  const state = { video: videoAnswer(), report: sessionAnswer(), fail: null, raw: null, fileStates: ['PROCESSING', 'ACTIVE'], requests: [], generated: [], files: new Map(), deleted: [], setups: [], hellos: [], audioBytes: 0, liveRefuse: 0, lastLoud: 0, interrupted: 0, sockets: new Set(), protocolErrors: [], delay: 0,
    script: [['Hello! Today we talk about your work. What do you do?', 'I am work in a software company in Pune with my team.'], ['Nice! We usually say: I work in a software company. What do you like about your job?', 'I like to talk with clients and I solve their problems every day.'], ['That is a good answer. How do you start your working day?', 'I check my email and then I join the daily standup meeting.']] };
  const wrong = (text) => { state.protocolErrors.push(text); };
  let files = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const send = (status, value, headers) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(value)); };
    state.requests.push(`${req.method} ${url.pathname}`);
    if (url.search.includes('key=')) wrong('the key is in the address');
    if (req.headers['x-goog-api-key'] !== KEY) return send(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
    if (state.fail && url.pathname.includes(state.fail.where ?? '')) { const f = state.fail; if (f.times && (f.times -= 1) === 0) state.fail = null; if (f.hang) return undefined; return send(f.status, f.body ?? { error: { message: 'secret detail of the provider' } }); }
    if (url.pathname === '/upload/v1beta/files') {
      const name = `files/f${(files += 1)}`;
      state.files.set(name, { mimeType: req.headers['x-goog-upload-header-content-type'], size: Number(req.headers['x-goog-upload-header-content-length']), got: 0, polls: 0 });
      return send(200, {}, { 'x-goog-upload-url': `http://${req.headers.host}/upload/session/${name}` });
    }
    const session = /^\/upload\/session\/(files\/.+)$/.exec(url.pathname);
    if (session) {
      const f = state.files.get(session[1]);
      if (Number(req.headers['x-goog-upload-offset']) !== f.got) wrong('wrong offset');
      f.got += body.length;
      if (!req.headers['x-goog-upload-command'].includes('finalize')) return send(200, {});
      if (f.got !== f.size) wrong('the file is not complete');
      return send(200, { file: { name: session[1], uri: `https://files.example/${session[1]}`, state: 'PROCESSING', mimeType: f.mimeType } });
    }
    const file = /^\/v1beta\/(files\/.+)$/.exec(url.pathname);
    if (file && req.method === 'DELETE') { if (state.keepFiles) return send(503, {}); state.deleted.push(file[1]); return send(200, {}); }
    if (file) { const f = state.files.get(file[1]); const s = state.fileStates[Math.min(f.polls, state.fileStates.length - 1)]; f.polls += 1; return send(200, { name: file[1], state: s }); }
    if (url.pathname.endsWith(':generateContent')) {
      const b = JSON.parse(body); state.generated.push(b);
      if (b.store !== false) wrong('store is not off');
      if (b.generationConfig?.responseMimeType !== 'application/json' || b.generationConfig.responseJsonSchema?.type !== 'object') wrong('no JSON schema');
      const isVideo = b.contents[0].parts.some((p) => p.fileData);
      const answer = isVideo ? state.video : state.report;
      if (state.delay) await new Promise((next) => { setTimeout(next, state.delay); });
      const text = state.raw ?? JSON.stringify(typeof answer === 'function' ? answer(b) : answer);
      return send(200, { candidates: [{ finishReason: state.finish ?? 'STOP', content: { parts: [{ text: 'thinking', thought: true }, { text }] } }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 50, totalTokenCount: 1550 } });
    }
    if (/^\/v1beta\/models\/[\w.-]+$/.test(url.pathname)) return send(200, { name: url.pathname.slice(8), supportedGenerationMethods: state.methods ?? (url.pathname.includes('live') ? ['bidiGenerateContent'] : ['generateContent', 'countTokens']) });
    return send(404, { error: { message: 'not found' } });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    const status = url.searchParams.get('key') !== KEY ? 403 : state.liveRefuse;
    if (status || !url.pathname.endsWith('GenerativeService.BidiGenerateContent')) { socket.end(`HTTP/1.1 ${status || 404} No\r\nContent-Length: 0\r\n\r\n`); return; }
    wss.handleUpgrade(req, socket, head, (ws) => talk(ws));
  });
  state.turn = 0;
  /** As if the student had started to talk over the coach. */
  state.interrupt = () => { state.interrupted += 1; for (const ws of state.sockets) ws.send(JSON.stringify({ serverContent: { interrupted: true } })); };
  function talk(ws) {
    state.sockets.add(ws); ws.on('close', () => state.sockets.delete(ws));
    const send = (m) => ws.readyState === 1 && ws.send(Buffer.from(JSON.stringify(m)));
    let ready = false; let bytes = 0; let busy = false;
    const say = async (text) => {
      busy = true;
      const stopAt = state.interrupted; const words = text.split(' '); const sound = tone(speech, 200 + state.turn * 20);
      for (let i = 0; i < words.length && stopAt === state.interrupted; i += 4) { send({ serverContent: { outputTranscription: { text: `${words.slice(i, i + 4).join(' ')} ` } } }); send({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: sound.toString('base64') } }] } } }); await new Promise((next) => { setTimeout(next, speech ? 30 : 0); }); }
      send({ serverContent: { generationComplete: true } }); send({ serverContent: { turnComplete: true }, usageMetadata: { promptTokenCount: 100, responseTokenCount: 40, totalTokenCount: 140 } });
      busy = false; bytes = 0;
    };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.setup) {
        state.setups.push(m.setup); ready = true;
        if (!m.setup.model?.startsWith('models/') || m.setup.generationConfig?.responseModalities?.[0] !== 'AUDIO') wrong('bad setup');
        send({ setupComplete: {} }); send({ sessionResumptionUpdate: { resumable: true, newHandle: `h${state.setups.length}` } });
        return;
      }
      if (!ready) { wrong('data before setup'); return; }
      if (m.realtimeInput?.text) { state.hellos.push(m.realtimeInput.text); say(state.script[Math.min(state.turn, state.script.length - 1)][0]); return; }
      const audio = m.realtimeInput?.audio;
      if (!audio) return;
      if (audio.mimeType !== 'audio/pcm;rate=16000') wrong('bad sound format');
      const pcm = Buffer.from(audio.data, 'base64'); const n = pcm.length; state.audioBytes += n;
      if (pcm.some((x) => x)) state.lastLoud = Date.now();
      if (busy) return;
      bytes += n;
      if (bytes < heard) return; // "hears" an answer after enough sound
      bytes = 0; busy = true;
      const said = state.script[Math.min(state.turn, state.script.length - 1)][1]; state.turn += 1;
      for (const w of said.match(/\S+\s*/g)) send({ serverContent: { inputTranscription: { text: w } } });
      say(state.script[Math.min(state.turn, state.script.length - 1)][0]);
    });
  }
  await new Promise((next) => { server.listen(port, '127.0.0.1', next); });
  return { ...state, state, url: `http://127.0.0.1:${server.address().port}`, drop: (code = 1011, reason = 'gone') => state.sockets.forEach((ws) => ws.close(code, reason)), stop: () => new Promise((next) => { for (const ws of state.sockets) ws.terminate(); server.closeAllConnections(); server.close(next); }) };
}
