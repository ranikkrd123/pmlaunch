export class HttpError extends Error {
  constructor(status, message, { code, fields } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}
export const badRequest = (m, o) => new HttpError(400, m, { code: 'BAD_REQUEST', ...o });
export const unauthorized = (m = 'Please sign in to continue', o) => new HttpError(401, m, { code: 'UNAUTHORIZED', ...o });
export const forbidden = (m = 'You do not have access to this') => new HttpError(403, m, { code: 'FORBIDDEN' });
export const notFound = (what = 'Record') => new HttpError(404, `${what} not found`, { code: 'NOT_FOUND' });
export const conflict = (m, o) => new HttpError(409, m, { code: 'CONFLICT', ...o });
export const invalid = (m, fields) => new HttpError(422, m, { code: 'VALIDATION', fields });
