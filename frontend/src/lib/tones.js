import { useCallback, useEffect, useState } from 'react';
import api from './api';

// A doctor's fixed colours, the same on every screen: badge and name, and their tokens (panel, free, booked).
export const DOCTOR_TONES = [
  { badge: 'from-violet-500 to-violet-700', name: 'text-violet-800', panel: 'border-violet-200 bg-violet-50/60', free: 'border-violet-300 hover:border-violet-500 hover:bg-violet-50', booked: 'border-violet-800 bg-violet-700 hover:bg-violet-800' },
  { badge: 'from-teal-600 to-teal-700', name: 'text-teal-800', panel: 'border-teal-200 bg-teal-50/60', free: 'border-teal-300 hover:border-teal-500 hover:bg-teal-50', booked: 'border-teal-800 bg-teal-700 hover:bg-teal-800' },
  { badge: 'from-rose-500 to-rose-700', name: 'text-rose-800', panel: 'border-rose-200 bg-rose-50/60', free: 'border-rose-300 hover:border-rose-500 hover:bg-rose-50', booked: 'border-rose-800 bg-rose-700 hover:bg-rose-800' },
  { badge: 'from-blue-600 to-blue-800', name: 'text-blue-800', panel: 'border-blue-200 bg-blue-50/60', free: 'border-blue-300 hover:border-blue-500 hover:bg-blue-50', booked: 'border-blue-800 bg-blue-700 hover:bg-blue-800' },
  { badge: 'from-amber-600 to-amber-800', name: 'text-amber-900', panel: 'border-amber-200 bg-amber-50/60', free: 'border-amber-300 hover:border-amber-500 hover:bg-amber-50', booked: 'border-amber-800 bg-amber-700 hover:bg-amber-800' },
  { badge: 'from-slate-600 to-slate-800', name: 'text-slate-800', panel: 'border-slate-200 bg-slate-50/60', free: 'border-slate-300 hover:border-slate-500 hover:bg-slate-50', booked: 'border-slate-800 bg-slate-700 hover:bg-slate-800' },
];
export const NO_DOCTOR = { badge: 'from-ink-400 to-ink-500', name: 'text-emerald-700', panel: 'border-ink-100 bg-ink-50/40', free: 'border-emerald-300 hover:border-emerald-500 hover:bg-emerald-50', booked: 'border-sky-700 bg-sky-600 hover:bg-sky-700' };
// By the order they were added, so sorting or renaming does not change a colour.
export const toneOf = (tones, list, key, id, none) => {
  const i = list.map((x) => x[key]).sort((x, y) => x - y).indexOf(Number(id));
  return i < 0 ? none : tones[i % tones.length];
};
export const initials = (name) => name.replace(/^dr\.?\s+/i, '').split(/[\s.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

// (DoctorId) => that doctor's colours. Until the doctors are loaded everyone has the plain ones.
export function useDoctorTone() {
  const [doctors, setDoctors] = useState([]);
  useEffect(() => { api.get('/employees', { params: { type: 'Doctor' } }).then((r) => setDoctors(r.data)).catch(() => {}); }, []);
  return useCallback((id) => toneOf(DOCTOR_TONES, doctors, 'EmployeeId', id, NO_DOCTOR), [doctors]);
}
