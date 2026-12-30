import { useEffect, useState } from 'react';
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
