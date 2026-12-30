// The only place that talks to the Gemini HTTP API. The key goes out in a header and is never part of an address, a log line or an answer.
// Field names: https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AiError } from './errors.js';

const PIECE = 8 * 1024 * 1024; // the API wants multiples of 256 KB
const READY_WITHIN = 5 * 60_000;
const ANSWER_WITHIN = 280_000;
const wait = (ms) => new Promise((next) => { setTimeout(next, ms); });

function codeFor(status, body) {
  if (status === 401 || status === 403 || (status === 400 && /API_KEY_INVALID|API key/i.test(body))) return 'BAD_KEY';
  if (status === 404) return 'NO_MODEL';
  if (status === 402 || status === 429) return 'QUOTA';
  if (status === 408 || status === 504) return 'TIMEOUT';
  return status >= 500 ? 'UNAVAILABLE' : 'REJECTED';
}
async function call(url, { method = 'GET', headers, body, timeout = 60_000 } = {}) {
  if (!env.aiReady) throw new AiError('NOT_CONFIGURED');
  let res; let text;
  try {
    res = await fetch(new URL(url, env.GEMINI_API_URL), { method, body, redirect: 'error', headers: { 'x-goog-api-key': env.GEMINI_API_KEY, ...headers }, signal: AbortSignal.timeout(timeout) });
    text = await res.text();
  } catch (e) {
    throw new AiError(e.name === 'TimeoutError' ? 'TIMEOUT' : 'UNAVAILABLE');
  }
  if (!res.ok) throw new AiError(codeFor(res.status, text), { status: res.status });
  return { headers: res.headers, json: () => { try { return JSON.parse(text); } catch { throw new AiError('MALFORMED'); } } };
}
const json = (value) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

// ---- files ----
/** Sends a stored file piece by piece, so a large video never sits in memory. Returns { name, uri, mimeType }. */
export async function uploadFile({ store, key, size, mimeType }) {
  const start = await call('/upload/v1beta/files', {
    method: 'POST', body: JSON.stringify({ file: { display_name: 'training-video' } }),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(size), 'X-Goog-Upload-Header-Content-Type': mimeType },
  });
  const target = start.headers.get('x-goog-upload-url');
  // The address of the answer gets the key and the video, so it must be the same service.
  if (!target || new URL(target).origin !== new URL(env.GEMINI_API_URL).origin) throw new AiError('MALFORMED');
  let last;
  for (let offset = 0; offset < size; offset += PIECE) {
    const length = Math.min(PIECE, size - offset);
    const body = await store.read(key, offset, length).catch(() => null);
    if (body?.length !== length) throw new AiError('FILE_MISSING');
    last = await call(target, { method: 'POST', body, timeout: 180_000, headers: { 'X-Goog-Upload-Offset': String(offset), 'X-Goog-Upload-Command': offset + length === size ? 'upload, finalize' : 'upload' } });
  }
  const file = last?.json().file;
  if (!/^files\/[\w-]+$/.test(file?.name ?? '') || !file.uri) throw new AiError('MALFORMED');
  return { name: file.name, uri: file.uri, mimeType, state: file.state };
}
/** Google prepares a video before a model can read it. */
export async function waitUntilReady(file, { pause = env.isTest ? 20 : 3000 } = {}) {
  const end = Date.now() + READY_WITHIN;
  for (let { state } = file; state !== 'ACTIVE';) {
    if (state === 'FAILED') throw new AiError('BAD_MEDIA');
    if (Date.now() > end) throw new AiError('TIMEOUT');
    await wait(pause);
    ({ state } = (await call(`/v1beta/${file.name}`)).json());
  }
}
/** Google deletes files after 48 hours by itself; this does it at once. */
export const deleteFile = (file) => call(`/v1beta/${file.name}`, { method: 'DELETE' }).then(() => true, (e) => e.status === 404);

// ---- structured answers ----
const count = (n) => (Number.isFinite(n) ? n : null);
export const usageOf = (u) => ({ inputTokens: count(u?.promptTokenCount), outputTokens: u ? (u.candidatesTokenCount ?? u.responseTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) : null, totalTokens: count(u?.totalTokenCount) });
const BLOCKED = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'LANGUAGE'];

/** Asks for JSON of the given zod shape and checks the answer against it. Returns { data, usage, model }. */
export async function generateJson({ system, parts, schema, maxOutputTokens = 32_768 }) {
  const { $schema, ...responseJsonSchema } = z.toJSONSchema(schema, { io: 'input' });
  const res = (await call(`/v1beta/models/${env.GEMINI_MODEL}:generateContent`, {
    method: 'POST', timeout: ANSWER_WITHIN,
    ...json({
      systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], store: false,
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema, maxOutputTokens },
    }),
  })).json();
  const usage = usageOf(res.usageMetadata);
  const answer = res.candidates?.[0];
  if (res.promptFeedback?.blockReason || BLOCKED.includes(answer?.finishReason)) throw new AiError('BLOCKED', { usage });
  if (answer?.finishReason === 'MAX_TOKENS') throw new AiError('TOO_LONG', { usage });
  let data;
  try { data = JSON.parse((answer?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')); } catch { throw new AiError('MALFORMED', { usage }); }
  const checked = schema.safeParse(data);
  if (!checked.success) throw new AiError('MALFORMED', { usage });
  return { data: checked.data, usage, model: env.GEMINI_MODEL };
}

/** Asks only for the description of the two models. This uses no tokens. */
export async function checkModels() {
  const look = async (model, method) => {
    try {
      const { supportedGenerationMethods: can } = (await call(`/v1beta/models/${model}`, { timeout: 15_000 })).json();
      if (Array.isArray(can) && !can.includes(method)) throw new AiError('NO_MODEL'); // the model exists, but not for this use
      return { model, ok: true };
    } catch (e) { return { model, ok: false, code: e.code, message: e.message }; }
  };
  const [video, coach] = await Promise.all([look(env.GEMINI_MODEL, 'generateContent'), look(env.GEMINI_LIVE_MODEL, 'bidiGenerateContent')]);
  return { video, coach };
}
