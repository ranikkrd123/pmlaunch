// Checks the REAL Gemini with the key from the environment: npm run ai:check
// Needs GEMINI_API_KEY in server/.env. It uses a sentence spoken by a computer voice, no student data and no database. It uses a few thousand tokens.
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { checkModels, deleteFile, generateJson, uploadFile, waitUntilReady } from '../src/services/ai/gemini.js';
import { openLive } from '../src/services/ai/live.js';
import { VIDEO_SYSTEM, coachSystem } from '../src/services/ai/prompts.js';
import { groundMistakes, videoShape } from '../src/services/ai/shapes.js';

if (!env.aiReady) { console.error('GEMINI_API_KEY is not set. Put it in server/.env first.'); process.exit(2); }
let failed = 0;
const step = async (name, fn) => { const t = Date.now(); try { const text = await fn(); console.log(`PASS  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)\n      ${text}`); } catch (e) { failed += 1; console.log(`FAIL  ${name}: ${e.code ?? ''} ${e.message}`); } };
const sample = path.join(import.meta.dirname, 'fixtures/speech.wav');
const wav = await fs.readFile(sample);
const pcm = wav.subarray(wav.indexOf('data') + 8);

await step('Models are available', async () => { const r = await checkModels(); for (const x of [r.video, r.coach]) if (!x.ok) throw new Error(`${x.model}: ${x.message}`); return `${r.video.model}, ${r.coach.model}`; });
await step('Transcript and corrections of spoken English', async () => {
  const store = { read: async (_key, start, length) => wav.subarray(start, start + length) };
  const file = await uploadFile({ store, key: 'sample', size: wav.length, mimeType: 'audio/wav' });
  try {
    await waitUntilReady(file, { pause: 1000 });
    const { data, usage } = await generateJson({ system: VIDEO_SYSTEM, schema: videoShape, parts: [{ fileData: { fileUri: file.uri, mimeType: file.mimeType } }, { text: 'TASK\nTitle: Introduce yourself\nQuestions:\n1. What is your name?\n2. Where do you work?\n\nVIDEOS\nVideo 1' }] });
    const mistakes = groundMistakes(data.mistakes, data.segments.map((s, i) => ({ seq: i + 1, text: s.text })));
    if (!/ravi/i.test(data.segments.map((s) => s.text).join(' '))) throw new Error('The transcript does not contain the name');
    if (!mistakes.length) throw new Error('No mistake was found in a sentence with three mistakes');
    return `"${data.segments.map((s) => s.text).join(' ')}"\n      ${mistakes.map((m) => `${m.original} -> ${m.corrected}`).join('; ')}\n      ${usage.totalTokens} tokens`;
  } finally { await deleteFile(file); }
});
await step('Live conversation: the coach speaks, hears the sample and answers', () => new Promise((yes, no) => {
  const said = { coach: '', student: '' }; let bytes = 0; let turns = 0; let sending = null; let spokenAt = 0; let first = 0;
  const end = (error) => { clearTimeout(guard); clearInterval(sending); live.close(); if (error) no(error); else yes(`heard: "${said.student.trim()}"\n      coach: "${said.coach.trim()}"\n      ${Math.round(bytes / 48_000)} s of voice received, answer began ${first - spokenAt} ms after the sample ended`); };
  const guard = setTimeout(() => end(new Error(`No complete exchange within 50 seconds (turns: ${turns})`)), 50_000);
  const live = openLive({
    systemFor: () => coachSystem({ topic: { title: 'Introducing yourself', about: 'Self introduction' }, days: [], level: 'beginner', weak: [] }), hello: () => 'The learner has just joined. Greet them in one short sentence and ask for their name.',
    on(event, v) {
      if (event === 'ready' && !v.again) live.greet();
      if (event === 'audio') { bytes += v.data.length * 0.75; if (turns && spokenAt) first ||= Date.now(); }
      if (event === 'text') said[v.role] += v.text;
      if (event === 'turn') { turns += 1; if (turns === 1) speak(); else if (said.student && spokenAt) end(); }
      if (event === 'closed' && v?.error) end(v.error);
    },
  });
  function speak() { let at = 0; sending = setInterval(() => { const piece = pcm.subarray(at, at + 3200); at += 3200; live.audio(piece.length === 3200 ? piece : Buffer.alloc(3200)); if (at >= pcm.length) spokenAt ||= Date.now(); }, 100); }
}));
console.log(failed ? `${failed} of 3 failed` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
