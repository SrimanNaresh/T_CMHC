import { useEffect, useState } from 'react';
import api, { errMsg } from './api';
import { useBranches } from './branches';
import { Input, Select, useToast } from '../components/ui';

// Bulk Edit in the Patient Directory: the ticked rows of the list turn into boxes, on the same screen.
const FIELDS = ['Name', 'MobileNo', 'Age', 'Gender', 'BranchId', 'Referral'];
const LABEL = { Name: 'Name', MobileNo: 'Mobile No', Age: 'Age', Gender: 'Gender', BranchId: 'Branch', Referral: 'Referral' };
const GENDERS = ['Male', 'Female', 'Other'];
const text = (v) => (v === null || v === undefined ? '' : String(v));

// What is wrong with one changed value ('' = fine). Values left alone are never checked.
const problem = (k, v) => {
  if (k === 'Name' && !v.trim()) return 'Name is required';
  if (k === 'MobileNo' && v && !/^\d{10}$/.test(v)) return 'Mobile No must be 10 digits';
  if (k === 'Age' && v && !(/^\d+$/.test(v) && Number(v) <= 120)) return 'Age must be 0 to 120';
  return '';
};

// patients = the rows being edited. Only what was changed is sent, and all of it is saved or none.
export function useBulkEdit(patients) {
  const toast = useToast();
  const { active: branches } = useBranches();
  const [referrals, setReferrals] = useState([]);
  const [edits, setEdits] = useState({}); // { PatientId: { field: new text } }
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/assessment-options').then((r) => setReferrals(r.data.filter((o) => o.Field === 'referral').map((o) => o.Label))).catch(() => {}); }, []);

  const value = (p, k) => edits[p.PatientId]?.[k] ?? text(p[k]);
  const changed = (p, k) => value(p, k) !== text(p[k]);
  const wrong = (p, k) => (changed(p, k) ? problem(k, value(p, k)) : '');
  const set = (list, k, v) => setEdits((s) => {
    const n = { ...s };
    for (const p of list) n[p.PatientId] = { ...n[p.PatientId], [k]: v };
    return n;
  });
  const dirty = patients.filter((p) => FIELDS.some((k) => changed(p, k)));

  // true = saved (or nothing to save)
  const save = async () => {
    for (const p of dirty) {
      for (const k of FIELDS) if (wrong(p, k)) { toast(`${p.PatientCode}: ${wrong(p, k)}`, 'error'); return false; }
    }
    setBusy(true);
    try {
      const rows = dirty.map((p) => ({ PatientId: p.PatientId, ...Object.fromEntries(FIELDS.filter((k) => changed(p, k)).map((k) => [k, value(p, k)])) }));
      if (rows.length) await api.post('/patients/bulk', { rows });
      toast(`${rows.length} patient${rows.length === 1 ? '' : 's'} updated`);
      return true;
    } catch (e) { toast(errMsg(e), 'error'); return false; } finally { setBusy(false); }
  };

  // The box for one value of one row.
  const box = (p, k) => {
    const bad = wrong(p, k);
    const props = {
      'aria-label': `${LABEL[k]} of ${p.PatientCode}`, title: bad || undefined, value: value(p, k),
      className: `!h-8 !px-2 !py-0 !text-13 ${k === 'Age' ? 'min-w-[3.5rem]' : 'min-w-[7rem]'} ${!changed(p, k) ? '' : bad ? '!border-red-500 !bg-red-50' : '!border-teal-500 !bg-teal-50'}`,
      onChange: (e) => set([p], k, k === 'MobileNo' || k === 'Age' ? e.target.value.replace(/\D/g, '') : e.target.value),
    };
    if (k === 'Gender') return <Select {...props}><option value="">—</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</Select>;
    if (k === 'BranchId') {
      return (
        <Select {...props}>
          {!p.BranchId && <option value="">—</option>}
          {p.BranchId && !branches.some((b) => b.BranchId === p.BranchId) && <option value={p.BranchId}>{p.BranchName} (removed)</option>}
          {branches.map((b) => <option key={b.BranchId} value={b.BranchId}>{b.BranchName}</option>)}
        </Select>
      );
    }
    if (k === 'Referral') return <Input {...props} list="bulk-referrals" maxLength={200} />;
    if (k === 'Name') return <Input {...props} maxLength={200} />;
    return <Input {...props} inputMode="numeric" maxLength={k === 'Age' ? 3 : 10} />;
  };

  // Drop-downs that put one value in every row being edited; each row can still be changed after.
  const all = (k, options) => (
    <label className="block" key={k}>
      <span className="label">{LABEL[k]}</span>
      <Select aria-label={`${LABEL[k]} for all`} value="" disabled={!patients.length} onChange={(e) => set(patients, k, e.target.value)}>
        <option value="" disabled>Set for all…</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </label>
  );
  const setForAll = (
    <>
      <datalist id="bulk-referrals">{referrals.map((r) => <option key={r} value={r} />)}</datalist>
      {all('Gender', GENDERS.map((g) => [g, g]))}
      {branches.length > 0 && all('BranchId', branches.map((b) => [b.BranchId, b.BranchName]))}
      {all('Referral', referrals.map((r) => [r, r]))}
    </>
  );

  return { box, setForAll, save, busy, dirty, hasBranches: branches.length > 0, reset: () => setEdits({}), drop: (id) => setEdits(({ [id]: _, ...rest }) => rest) };
}
