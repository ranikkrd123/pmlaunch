import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { dropPush } from './push.js';
import { api, errorInfo, refreshSession, setAccessToken, setSessionEndHandler } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, platformName: 'Training CRM' });

  const accept = useCallback((data) => {
    setAccessToken(data.accessToken);
    setState({ status: 'in', user: data.user, platformName: data.platformName });
  }, []);
  const clear = useCallback(() => {
    setAccessToken(null);
    setState((s) => ({ ...s, status: 'out', user: null }));
  }, []);
  const restore = useCallback((quiet) => {
    if (quiet !== true) setState((s) => ({ ...s, status: 'loading' }));
    refreshSession().then(accept).catch((e) => {
      // A server that is down is not the same as being signed out.
      if ([401, 403].includes(errorInfo(e).status)) clear();
      else setState((s) => ({ ...s, status: 'offline' }));
    });
  }, [accept, clear]);

  useEffect(() => { setSessionEndHandler(clear); restore(); }, [clear, restore]);
  // Browsers do not always report that the connection is back, so the app tries again by itself.
  useEffect(() => { if (state.status !== 'offline') return undefined; const t = setInterval(() => restore(true), 6000); return () => clearInterval(t); }, [state.status, restore]);
  useEffect(() => { document.title = state.platformName; }, [state.platformName]);

  const value = useMemo(() => ({
    ...state, restore,
    login: async (body) => accept((await api.post('/auth/login', body, { skipRefresh: true })).data),
    logout: async () => { await Promise.all([api.post('/auth/logout').catch(() => {}), Promise.race([dropPush(), new Promise((r) => { setTimeout(r, 3000); })])]); clear(); },
    setUser: (user) => setState((s) => ({ ...s, user })),
    setPlatformName: (platformName) => setState((s) => ({ ...s, platformName })),
  }), [state, accept, clear, restore]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
