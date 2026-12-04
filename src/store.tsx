import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Config, Employee, Permission, State } from './types';
import { buildSeed } from './data/seed';
import { activeConfig, empById } from './lib/engine';
import { audit } from './lib/actions';
import { tr } from './i18n';
import { fmtDateFmt } from './lib/dates';

const KEY = 'shiftora-mvp-state-v3';

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      if (s.schemaVersion === 3) return s;
    }
  } catch { /* ignore */ }
  return buildSeed();
}

export interface Toast { id: number; text: string; kind: 'ok' | 'warn' | 'err'; }

interface Ctx {
  s: State;
  cfg: Config;
  me: Employee;
  can: (p: Permission) => boolean;
  inScope: (deptId: string) => boolean;
  act: (action: string, fn: (d: State) => void, opts?: { category?: string; detail?: string; silent?: boolean }) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  money: (n: number, digits?: number) => string;
  date: (iso: string) => string;
  reset: () => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  toasts: Toast[];
}

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State>(load);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const tid = useRef(0);

  useEffect(() => {
    const h = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(s)), 150);
    return () => clearTimeout(h);
  }, [s]);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = ++tid.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  const act: Ctx['act'] = useCallback((action, fn, opts) => {
    setS((prev) => {
      const d = structuredClone(prev);
      fn(d);
      if (!opts?.silent) audit(d, prev.currentUserId, action, opts?.category ?? 'General', opts?.detail);
      return d;
    });
  }, []);

  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    setS(buildSeed());
  }, []);

  const value = useMemo<Ctx>(() => {
    const me = empById(s, s.currentUserId) ?? s.employees[0];
    const cfg = activeConfig(s);
    const perms = new Set(s.permissions[me.role] ?? []);
    const cur = { USD: 'USD', EUR: 'EUR', GBP: 'GBP', CAD: 'CAD' }[s.locale.currency];
    const nf = new Intl.NumberFormat(s.locale.language === 'es' ? 'es-US' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 });
    const nf2 = new Intl.NumberFormat(s.locale.language === 'es' ? 'es-US' : 'en-US', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return {
      s, cfg, me,
      can: (p) => perms.has(p),
      inScope: (deptId) => me.role === 'sysAdmin' || me.role === 'payroll' || me.scopeDeptIds.length === 0 || me.scopeDeptIds.includes(deptId),
      act,
      t: (key, vars) => tr(me.role === 'employee' ? me.language : s.locale.language, key, vars),
      money: (n, digits = 0) => (digits ? nf2 : nf).format(n),
      date: (iso) => fmtDateFmt(iso, s.locale.dateFormat),
      reset, toast, toasts,
    };
  }, [s, act, reset, toast, toasts]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore outside provider');
  return c;
}
