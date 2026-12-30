import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import api from './api';
import { Field, Select } from '../components/ui';

// Branches (Clinic Profile › Branches): the places the doctor sees patients. Used by Patient Registration
// and Booking; while the clinic has none, the Branch box is not shown at all.
const KEY = 'cmhc-branch'; // branch last used on this computer
export const rememberBranch = (id) => { if (id) localStorage.setItem(KEY, String(id)); };

export function useBranches() {
  const [all, setAll] = useState([]); // includes removed ones (IsActive false), for older records
  useEffect(() => { api.get('/branches').then((r) => setAll(r.data)).catch(() => {}); }, []);
  const active = all.filter((b) => b.IsActive);
  // First of these ids that is still in use; else this computer's last branch, or the only one there is.
  const pickDefault = (...ids) => {
    const id = [...ids, localStorage.getItem(KEY)].map(Number).find((x) => active.some((b) => b.BranchId === x));
    return id || (active.length === 1 ? active[0].BranchId : '');
  };
  return { all, active, pickDefault };
}

export function BranchField({ branches, value, onChange, required, className }) {
  const { all, active } = branches;
  const old = value && !active.some((b) => b.BranchId === Number(value)) ? all.find((b) => b.BranchId === Number(value)) : null;
  return (
    <Field label="Branch" required={required} className={className}>
      <Select value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Select branch —</option>
        {old && <option value={old.BranchId}>{old.BranchName} (removed)</option>}
        {active.map((b) => <option key={b.BranchId} value={b.BranchId}>{b.BranchName}</option>)}
      </Select>
    </Field>
  );
}

// Names of these branches in the list order; none = all branches.
export function branchNames({ all }, ids) {
  if (!ids?.length) return 'All branches';
  return all.filter((b) => ids.includes(b.BranchId)).map((b) => (b.IsActive ? b.BranchName : `${b.BranchName} (removed)`)).join(', ');
}

// Does this staff member work at the branch? No branch picked, or none set for the person = yes.
export const worksAt = (staff, branchId) => !branchId || !staff.BranchIds?.length || staff.BranchIds.includes(Number(branchId));

// Tick list of branches. value: array of BranchIds; empty = all branches.
export function BranchMultiField({ branches, value, onChange, className = '' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button').focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('focusin', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const text = branchNames(branches, value);
  const shown = branches.all.filter((b) => b.IsActive || value.includes(b.BranchId));
  const row = 'flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-13 text-ink-800 hover:bg-brand-50';
  const tick = 'h-4 w-4 shrink-0 accent-brand-600';
  return (
    <div ref={box} className={`relative min-w-0 ${className}`}>
      <span className="label">Branch{value.length > 1 && <span className="text-brand-700"> ({value.length} selected)</span>}</span>
      <button type="button" aria-label={`Branch: ${text}`} aria-expanded={open} title={text} onClick={() => setOpen(!open)}
        className="input flex items-center justify-between gap-2 text-left">
        <span className="truncate">{text}</span><ChevronDown size={15} className={`shrink-0 text-ink-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="group" aria-label="Branches" className="absolute inset-x-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-ink-200 bg-white p-1 shadow-elevated">
          <label className={`${row} font-semibold`}><input type="checkbox" className={tick} checked={!value.length} onChange={() => onChange([])} />All branches</label>
          <div className="my-1 border-t border-ink-100" />
          {shown.map((b) => (
            <label key={b.BranchId} className={row}>
              <input type="checkbox" className={tick} checked={value.includes(b.BranchId)}
                onChange={(e) => onChange(e.target.checked ? [...value, b.BranchId] : value.filter((x) => x !== b.BranchId))} />
              <span className="min-w-0 break-words">{b.BranchName}{!b.IsActive && ' (removed)'}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
