import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorInfo } from './api.js';

/** GET with loading and error state. Old data stays on screen while new filters load. */
export function useFetch(url, params) {
  const key = url && JSON.stringify([url, params]);
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(url) });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!key) { setState({ data: null, error: null, loading: false }); return undefined; }
    const controller = new AbortController();
    const [u, p] = JSON.parse(key);
    setState((s) => ({ ...s, loading: true, error: null }));
    api.get(u, { params: p, signal: controller.signal })
      .then(({ data }) => setState({ data, error: null, loading: false }))
      .catch((e) => { if (!controller.signal.aborted) setState((s) => ({ data: s.data, error: errorInfo(e), loading: false })); });
    return () => controller.abort();
  }, [key, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((data) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}

/** Filters kept in the address bar, so they survive reload and can be linked to. */
export function useFilters() {
  const [search, setSearch] = useSearchParams();
  const filters = Object.fromEntries([...search].filter(([, v]) => v));
  const setFilter = (patch) => setSearch((prev) => {
    const next = new URLSearchParams(prev);
    if (!('page' in patch)) next.delete('page');
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    return next;
  }, { replace: true });
  return [filters, setFilter, () => setSearch({}, { replace: true })];
}

export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const set = (patch) => {
    setValues((v) => ({ ...v, ...(typeof patch === 'function' ? patch(v) : patch) }));
    if (typeof patch !== 'function') setErrors((e) => { const n = { ...e }; for (const k of Object.keys(patch)) delete n[k]; return n; });
  };
  const bind = (name) => ({ value: values[name] ?? '', onChange: (e) => set({ [name]: e.target.value }), error: errors[name], name });
  const submit = async (fn) => {
    if (lock.current) return undefined; // state updates are too slow to stop a double click
    lock.current = true;
    setBusy(true); setErrors({}); setMessage('');
    try {
      return await fn(values);
    } catch (e) {
      const info = errorInfo(e);
      setErrors(info.fields); setMessage(info.message);
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { values, set, bind, errors, message, busy, submit, reset: setValues };
}
