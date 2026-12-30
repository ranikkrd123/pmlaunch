// Failures of the AI service. `code` is stored and logged; people only ever see the text below.
export const AI_ERRORS = {
  NOT_CONFIGURED: 'The AI service is not set up yet.',
  BAD_KEY: 'The AI service refused the access key.',
  NO_MODEL: 'The chosen AI model is not available.',
  QUOTA: 'The AI service has reached its usage limit for now.',
  TIMEOUT: 'The AI service took too long to answer.',
  UNAVAILABLE: 'The AI service is not available at the moment.',
  REJECTED: 'The AI service did not accept the request.',
  BLOCKED: 'The AI service did not process this content because of its safety rules.',
  MALFORMED: 'The AI service sent an answer that could not be used.',
  TOO_LONG: 'The answer of the AI service was too long to be complete.',
  BAD_MEDIA: 'The AI service could not read this video.',
  FILE_MISSING: 'The video file could not be read.',
  NOT_ELIGIBLE: 'The age of this student is not verified, so AI cannot be used.',
  INTERNAL: 'The analysis could not be finished.',
};
const RETRY = new Set(['QUOTA', 'TIMEOUT', 'UNAVAILABLE', 'MALFORMED', 'INTERNAL']);

export class AiError extends Error {
  constructor(code, { status, usage } = {}) {
    super(AI_ERRORS[code] ?? AI_ERRORS.INTERNAL);
    this.name = 'AiError';
    this.code = code;
    this.status = status; // HTTP status or WebSocket close code, for the log
    this.usage = usage;
    this.retry = RETRY.has(code);
  }
}
export const errorText = (code) => (code ? AI_ERRORS[code] ?? AI_ERRORS.INTERNAL : null);
/** Never logs text from Gemini, addresses or student data: only the kind of failure. */
export function toAiError(err, where) {
  const e = err instanceof AiError ? err : new AiError('INTERNAL');
  console.error(`AI ${where} failed: ${e.code}${e.status ? ` (${e.status})` : ''}${e === err ? '' : ` ${err?.name}: ${err?.code ?? String(err?.message).slice(0, 200)}`}`);
  return e;
}
