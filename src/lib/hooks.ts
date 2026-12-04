import { useStore } from '../store';
import { posById } from './engine';
import type { Shift } from '../types';

/** Departments visible to the current user (entity filter + delegated scope) */
export function useDepts() {
  const { s, inScope } = useStore();
  return s.departments.filter((d) => (!s.activeEntityId || d.entityId === s.activeEntityId) && inScope(d.id));
}

export function useShiftsInDepts(deptIds: string[]) {
  const { s } = useStore();
  const set = new Set(deptIds);
  return s.shifts.filter((sh: Shift) => set.has(posById(s, sh.positionId).departmentId));
}

export const go = (route: string) => { window.location.hash = `#/${route}`; };
