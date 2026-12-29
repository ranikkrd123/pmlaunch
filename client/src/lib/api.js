import axios from 'axios';

// The access token lives in memory only. The refresh token is an httpOnly cookie that scripts cannot read.
let accessToken = null;
let refreshing = null;
let onSessionEnd = () => {};
export const setSessionEndHandler = (fn) => { onSessionEnd = fn; };
export const setAccessToken = (t) => { accessToken = t; };

export const api = axios.create({ baseURL: '/api', headers: { 'X-Requested-With': 'training-crm' } });
api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

export function refreshSession() {
  refreshing ??= api.post('/auth/refresh', null, { skipRefresh: true })
    .then(({ data }) => { setAccessToken(data.accessToken); return data; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

api.interceptors.response.use((r) => r, async (error) => {
  const { config, response } = error;
  if (response?.status !== 401 || config.skipRefresh || config.retried) throw error;
  try {
    await refreshSession();
  } catch (e) {
    if (e.response?.status === 401) onSessionEnd();
    throw error;
  }
  return api({ ...config, retried: true });
});

export function errorInfo(err) {
  const e = err?.response?.data?.error;
  if (e?.message) return { message: e.message, fields: e.fields ?? {}, code: e.code, status: err.response.status };
  if (err?.response) return { message: 'The server could not answer. Try again in a moment.', fields: {}, status: err.response.status };
  if (err?.code === 'ERR_NETWORK') return { message: 'Cannot reach the server. Check your connection.', fields: {}, network: true };
  return { message: err?.message || 'Something went wrong', fields: {} };
}

/** Opens a private document through a temporary link. */
export async function openFile(id, type = 'files') {
  const { data } = await api.get(`/${type}/${id}/url`);
  const a = document.createElement('a');
  a.href = data.url;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}
/** Saves a file made by the server, such as a report or certificate. */
export async function download(url, fileName, params) {
  const { data } = await api.get(url, { params, responseType: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
