import { hostSession, storage } from './storage.js';

async function request(method, url, body, contentType) {
  const headers = {};
  const session = storage.get('session'); // login token of the signed-in host
  if (session) headers['x-session'] = session;
  const { code, hostKey } = hostSession.get();
  if (hostKey) headers['x-host-key'] = hostKey;
  let payload = body;
  if (contentType) headers['Content-Type'] = contentType;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(url, { method, headers, body: payload });
  } catch {
    throw new Error('Cannot reach the server. Is it still running?');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.pinRequired = response.status === 401 || response.status === 429;
    throw error;
  }
  return data;
}

export const api = {
  info: () => request('GET', '/api/info'),
  me: () => request('GET', '/api/auth/me'),
  login: (username, password) => request('POST', '/api/auth/login', { username, password }),
  signup: (username, password) => request('POST', '/api/auth/signup', { username, password }),
  logout: () => request('POST', '/api/auth/logout'),
  list: () => request('GET', '/api/templates'),
  get: (id) => request('GET', `/api/templates/${id}`),
  create: (template) => request('POST', '/api/templates', template),
  save: (id, template) => request('PUT', `/api/templates/${id}`, template),
  duplicate: (id) => request('POST', `/api/templates/${id}/duplicate`),
  remove: (id) => request('DELETE', `/api/templates/${id}`),
  load: (id, resetScores) => {
    const { code } = hostSession.get();
    if (!code) return Promise.reject(new Error('Open the host page and start a game first.'));
    return request('POST', `/api/rooms/${code}/load`, { id, resetScores });
  },
  exportAccess: () => request('GET', '/api/export/access'),
  setExporters: (usernames) => request('PUT', '/api/export/exporters', { usernames }),
  startExport: (id, name, code) => request('POST', '/api/export/start', { id, name, code }),
  exportJob: (job) => request('GET', `/api/export/jobs/${job}`),
  createRoom: () => request('POST', '/api/rooms'),
  resumeRoom: (session) => request('POST', '/api/rooms/resume', session),
  roomExists: (code) => request('GET', `/api/rooms/${encodeURIComponent(code)}/exists`),
  saveGame: (code) => request('POST', `/api/rooms/${code}/save`),
  history: () => request('GET', '/api/history'),
  historyGame: (id) => request('GET', `/api/history/${id}`),
  removeGame: (id) => request('DELETE', `/api/history/${id}`),
  shared: (token) => request('GET', `/api/shared/${token}`),
  // Bundled, read-only starter pack of 6-answer prompts.
  // Bundled, read-only "gameshow" preset list: 7 answers per prompt.
  presetPack: () => request('GET', '/data/gameshowguy-7-answers.json'),
  starterPack: () => request('GET', '/data/gameshowguy-6-answers.json'),
  // The person's own custom prompt sets (data/prompt-sets on the server).
  promptSets: () => request('GET', '/api/prompt-sets'),
  promptSet: (id) => request('GET', `/api/prompt-sets/${id}`),
  createPromptSet: (set) => request('POST', '/api/prompt-sets', set),
  savePromptSet: (id, set) => request('PUT', `/api/prompt-sets/${id}`, set),
  duplicatePromptSet: (id) => request('POST', `/api/prompt-sets/${id}/duplicate`),
  removePromptSet: (id) => request('DELETE', `/api/prompt-sets/${id}`),
  upload: (file) => request('POST', '/api/uploads', file, file.type || 'application/octet-stream'),
  uploadAudio: (file) => request('POST', '/api/uploads?kind=audio', file, file.type || 'application/octet-stream'),
};
