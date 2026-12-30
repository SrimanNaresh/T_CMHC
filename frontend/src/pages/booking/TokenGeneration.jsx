import { useEffect, useState } from 'react';
import { Save, RotateCcw, Copy, Pencil, Trash2, Check, Plus, CalendarDays, Sun, Sunset, Coffee, CalendarOff, AlertCircle, MapPin, Stethoscope } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Button, PageHeader, Select, TimeInput12, useToast } from '../../components/ui';
import { useBranches, worksAt } from '../../lib/branches';
import { DOCTOR_TONES, NO_DOCTOR, initials, toneOf } from '../../lib/tones';
import { fClock } from '../../lib/fmt';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// The rows of each day: a Morning and an Evening session.
const ROWS = [
  { key: 'Clinic|Morning', vt: 'Clinic', session: 'Morning', def: { FromTime: '09:00', ToTime: '13:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15', BranchId: '', DoctorId: '', more: [] } },
  { key: 'Clinic|Evening', vt: 'Clinic', session: 'Evening', def: { FromTime: '16:00', ToTime: '20:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15', BranchId: '', DoctorId: '', more: [] } },
];
const FULL_DAY = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const TODAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
// Icon and label for each session row.
const ROW_LOOK = {
  'Clinic|Morning': { icon: Sun, label: 'Morning', dot: 'bg-amber-100 text-amber-600' },
  'Clinic|Evening': { icon: Sunset, label: 'Evening', dot: 'bg-indigo-100 text-indigo-600' },
};

// Fixed colours: a day by its tile, a branch by its card, a doctor by the badge and name.
const DAY_TONE = {
  Mon: { solid: 'bg-indigo-600', soft: 'bg-indigo-100 text-indigo-800' }, Tue: { solid: 'bg-emerald-700', soft: 'bg-emerald-100 text-emerald-800' },
  Wed: { solid: 'bg-sky-700', soft: 'bg-sky-100 text-sky-800' }, Thu: { solid: 'bg-amber-700', soft: 'bg-amber-100 text-amber-900' },
  Fri: { solid: 'bg-rose-600', soft: 'bg-rose-100 text-rose-800' }, Sat: { solid: 'bg-violet-600', soft: 'bg-violet-100 text-violet-800' },
  Sun: { solid: 'bg-red-700', soft: 'bg-red-100 text-red-800' },
};
const BRANCH_TONES = [
  { card: 'border-sky-200 border-l-sky-500 from-sky-100/70', pill: 'bg-sky-600' },
  { card: 'border-orange-200 border-l-orange-500 from-orange-100/70', pill: 'bg-orange-700' },
  { card: 'border-emerald-200 border-l-emerald-500 from-emerald-100/70', pill: 'bg-emerald-700' },
  { card: 'border-fuchsia-200 border-l-fuchsia-500 from-fuchsia-100/70', pill: 'bg-fuchsia-700' },
  { card: 'border-yellow-300 border-l-yellow-500 from-yellow-100/70', pill: 'bg-yellow-700' },
  { card: 'border-indigo-200 border-l-indigo-500 from-indigo-100/70', pill: 'bg-indigo-600' },
];
const NO_BRANCH = { card: 'border-ink-200 border-l-ink-400 from-ink-50', pill: 'bg-ink-500' };
const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// Every time slot of a session: the first doctor's (the row itself), then the other doctors' (more).
const slotsIn = (r) => (r.on ? [r, ...r.more.map((x) => ({ ...x, on: true }))] : []);
// Same rule as the server: From..To in steps of the minutes, skipping tokens that overlap the break.
function countTokens(f) {
  if (!f.on) return 0;
  const step = Number(f.TokenMinutes); const from = toMin(f.FromTime); const to = toMin(f.ToTime);
  const bf = toMin(f.BreakFrom); const bt = toMin(f.BreakTo);
  if (!step || step < 5 || from == null || to == null) return 0;
  let n = 0;
  for (let t = from; t + step <= to;) {
    if (bf != null && bt != null && t < bt && t + step > bf) { t = bt; continue; }
    n += 1; t += step;
  }
  return n;
}

const countRow = (r) => slotsIn(r).reduce((n, x) => n + countTokens(x), 0);

const addMin = (hm, n) => { const t = toMin(hm); if (t == null) return ''; const v = Math.min(Math.max(t + n, 0), 24 * 60 - 1); return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
// What is wrong with one open row's timing (same checks as the server), or ''.
function rowError(r) {
  const from = toMin(r.FromTime); const to = toMin(r.ToTime);
  if (from == null || to == null) return 'enter From and To';
  if (from >= to) return 'To must be after From';
  const bf = toMin(r.BreakFrom); const bt = toMin(r.BreakTo);
  if ((bf == null) !== (bt == null)) return 'enter both Break From and Break To, or neither';
  if (bf != null && (bf < from || bt > to)) return 'the break must be between From and To';
  if (bf != null && bf >= bt) return 'Break To must be after Break From';
  const m = Number(r.TokenMinutes);
  if (!Number.isInteger(m) || m < 5 || m > 240) return 'minutes per token must be 5 to 240';
  if (!countTokens(r)) return 'this timing gives no tokens';
  return '';
}
// Can these two time slots be the same doctor? "Any doctor" counts as everyone.
const sameDoctor = (a, b) => !a.DoctorId || !b.DoctorId || a.DoctorId === b.DoctorId;
const breakBad = (r) => { const e = rowError(r); return e.includes('break') || e.includes('Break'); };

// Saved rows -> { Mon: { 'Clinic|Morning': {on, FromTime, ...}, ... }, ... }. Missing timings are off, with defaults.
const slotForm = (r) => ({ FromTime: r.FromTime, ToTime: r.ToTime, BreakFrom: r.BreakFrom || '', BreakTo: r.BreakTo || '', TokenMinutes: String(r.TokenMinutes), BranchId: r.BranchId ? String(r.BranchId) : '', DoctorId: r.DoctorId ? String(r.DoctorId) : '' });
const toForm = (saved) => Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(ROWS.map((row) => {
  const [r, ...more] = (saved?.days || []).filter((x) => x.DayName === d && (x.VisitType || 'Clinic') === row.vt && (x.Session || '') === row.session);
  return [row.key, r
    ? { on: true, ...slotForm(r), more: more.map(slotForm) }
    : { on: false, ...row.def }];
}))]));

export default function TokenGeneration() {
  const toast = useToast();
  const [saved, setSaved] = useState(null);
  const [f, setF] = useState(toForm(null));
  const [busy, setBusy] = useState(false);
  const { active: branches } = useBranches(); // each session can be held at one branch
  const branchName = (id) => branches.find((b) => String(b.BranchId) === id)?.BranchName;
  const [doctors, setDoctors] = useState([]);
  useEffect(() => { api.get('/employees', { params: { type: 'Doctor' } }).then((r) => setDoctors(r.data)).catch((e) => toast(errMsg(e), 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const doctorOf = (id) => doctors.find((x) => String(x.EmployeeId) === id);
  // Day open in the editor beside the week. With nothing saved yet it starts on Monday.
  const [editDay, setEditDay] = useState(null);
  const loadSchedule = () => api.get('/token-schedule').then((r) => { setSaved(r.data); setF(toForm(r.data)); setEditDay(r.data?.days?.length ? null : 'Mon'); });
  useEffect(() => { loadSchedule(); }, []);

  const set = (d, k, patch) => setF({ ...f, [d]: { ...f[d], [k]: { ...f[d][k], ...patch } } });
  // Time slot i of a session: 0 = the first doctor's, 1.. = the others'.
  const setSlot = (d, k, i, patch) => set(d, k, i ? { more: f[d][k].more.map((x, j) => (j === i - 1 ? { ...x, ...patch } : x)) } : patch);
  // A new doctor starts with the first one's branch and timing (they may sit at the same time).
  const addDoctor = (d, k) => {
    const { on, more, ...first } = f[d][k];
    const used = [first, ...more].map((x) => x.DoctorId);
    const next = doctors.find((x) => worksAt(x, first.BranchId) && !used.includes(String(x.EmployeeId)));
    set(d, k, { more: [...more, { ...first, DoctorId: next ? String(next.EmployeeId) : '' }] });
  };
  const removeDoctor = (d, k, i) => {
    const { more } = f[d][k];
    set(d, k, i ? { more: more.filter((_, j) => j !== i - 1) } : { ...more[0], more: more.slice(1) });
  };
  // Copy one session of a day (e.g. Monday Morning) to every other day where that session is open.
  const othersOpen = (d, k) => DAYS.filter((x) => x !== d && f[x][k].on).length;
  const copySession = (d, k) => {
    setF(Object.fromEntries(DAYS.map((x) => [x, f[x][k].on ? { ...f[x], [k]: { ...f[d][k] } } : f[x]])));
    toast(`${d} ${ROW_LOOK[k].label} timing copied to the other open days. Save to keep it.`);
  };

  // Day-wise copy: one day's whole timing (every row, open or closed) onto the days picked.
  const [copyFrom, setCopyFrom] = useState(null); // day whose Copy picker is open
  const [copyTo, setCopyTo] = useState([]);
  const openCopy = (d) => { setCopyFrom(copyFrom === d ? null : d); setCopyTo([]); };
  const applyCopy = () => {
    const src = f[copyFrom];
    setF(Object.fromEntries(DAYS.map((d) => [d, copyTo.includes(d)
      ? Object.fromEntries(ROWS.map((row) => [row.key, { ...src[row.key] }]))
      : f[d]])));
    toast(`${copyFrom} timing copied to ${copyTo.join(', ')}. Save to keep it.`);
    setCopyFrom(null); setCopyTo([]);
  };
  useEffect(() => {
    if (!copyFrom) return undefined;
    const close = (e) => { if (!e.target.closest?.('[data-copy-picker]')) setCopyFrom(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [copyFrom]);

  // Delete: the day's every session becomes closed (a holiday); Save stores it.
  const deleteDay = (d) => {
    if (!window.confirm(`Delete ${d}'s timing? Morning and Evening on ${d} become closed. Click Save to keep this.`)) return;
    setF({ ...f, [d]: Object.fromEntries(ROWS.map((row) => [row.key, { on: false, ...row.def }])) });
    toast(`${d} timing deleted. Save to keep it.`);
  };

  const save = async () => {
    setBusy(true);
    try {
      const days = DAYS.flatMap((d) => ROWS.flatMap((row) => slotsIn(f[d][row.key]).map(({ on, more, ...r }) => (
        { DayName: d, VisitType: row.vt, Session: row.session, ...r, TokenMinutes: Number(r.TokenMinutes) }))));
      await api.post('/token-schedule', { days });
      toast('Token schedule saved');
      loadSchedule();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  // Every problem in the form, in day order, e.g. "Mon Clinic Morning: the break must be between From and To".
  const errors = DAYS.flatMap((d) => {
    const out = ROWS.flatMap((row) => slotsIn(f[d][row.key]).map((x, i, list) => {
      const name = doctorOf(x.DoctorId)?.Name;
      const clash = name && list.slice(0, i).some((y) => y.DoctorId === x.DoctorId && toMin(y.FromTime) < toMin(x.ToTime) && toMin(x.FromTime) < toMin(y.ToTime));
      const e = rowError(x) || (list.length > 1 && !x.DoctorId && 'choose a doctor for each time slot') || (clash && 'this doctor has two time slots at the same time');
      return e && `${d} ${row.session}${list.length > 1 && name ? ` (${name})` : ''}: ${e}`;
    }).filter(Boolean));
    const evening = slotsIn(f[d]['Clinic|Evening']);
    if (slotsIn(f[d]['Clinic|Morning']).some((m) => evening.some((x) => sameDoctor(m, x) && toMin(x.FromTime) < toMin(m.ToTime)))) out.push(`${d}: Evening must start after Morning ends`);
    return out;
  });
  const total = (key) => DAYS.reduce((n, d) => n + countRow(f[d][key]), 0);
  const weekTotal = ROWS.reduce((n, row) => n + total(row.key), 0);
  const changed = JSON.stringify(f) !== JSON.stringify(toForm(saved));
  const hasSaved = !!saved?.days?.length;
  const dayChanged = (d) => hasSaved && JSON.stringify(f[d]) !== JSON.stringify(toForm(saved)[d]);
  const dayOpen = (d) => ROWS.some((row) => f[d][row.key].on);

  const dayTokens = (d) => ROWS.reduce((n, row) => n + countRow(f[d][row.key]), 0);
  const openDays = DAYS.filter(dayOpen).length;
  const iconBtn = 'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors';
  const rowCols = `lg:grid lg:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)_56px_150px] lg:items-center lg:gap-3 ${editDay ? 'xl:max-2xl:grid-cols-[122px_minmax(0,1fr)_minmax(0,1fr)_42px_142px] xl:max-2xl:gap-2' : ''}`;

  // One session of a day in the week list: a card per doctor with their time, branch, minutes, break and tokens.
  // Beside the open editor the columns are narrow, so the badge goes and the time and branch get their own lines.
  const slim = (cls) => (editDay ? cls : '');
  const branchTone = (id) => toneOf(BRANCH_TONES, branches, 'BranchId', id, NO_BRANCH);
  const doctorTone = (id) => toneOf(DOCTOR_TONES, doctors, 'EmployeeId', id, NO_DOCTOR);
  const sessionCell = (d, row) => {
    const r = f[d][row.key]; const L = ROW_LOOK[row.key]; const Icon = L.icon;
    return (
      <div key={row.key} className="order-4 flex min-w-0 basis-full items-center gap-2 text-13 lg:order-none">
        <Icon size={15} aria-label={L.label} className={`shrink-0 lg:hidden ${!r.on ? 'text-ink-300' : row.session === 'Morning' ? 'text-amber-500' : 'text-indigo-500'}`} />
        {r.on ? (
          <ul className="min-w-0 flex-1 space-y-1">
            {slotsIn(r).map((x, i) => {
              const doc = doctorOf(x.DoctorId); const name = doc?.Name || (r.more.length ? 'Choose a doctor' : 'Any doctor');
              const time = `${fClock(x.FromTime)} – ${fClock(x.ToTime)}`; const place = branchName(x.BranchId); const n = countTokens(x);
              const pause = x.BreakFrom && `${fClock(x.BreakFrom)} – ${fClock(x.BreakTo)}`;
              const at = branchTone(x.BranchId); const who = doctorTone(x.DoctorId);
              return (
                <li key={i} title={[name, time, `${n} tokens`, place, `${x.TokenMinutes} min per token`, pause && `Break ${pause}`].filter(Boolean).join(' · ')}
                  className={`flex items-center gap-2 rounded-lg border border-l-4 bg-gradient-to-r to-white px-2 py-px ${at.card}`}>
                  <span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br text-10 font-bold text-white shadow-sm ${slim('xl:max-2xl:hidden')} ${who.badge}`}>
                    {doc ? initials(name) : <Stethoscope size={13} />}
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className={`truncate font-bold ${who.name}`}>{name}</p>
                    <p className={`flex flex-wrap items-center gap-x-2 text-11 text-ink-500 ${slim('xl:max-2xl:flex-col xl:max-2xl:items-start')}`}>
                      <span className="whitespace-nowrap font-medium tabular-nums text-ink-700">{time}</span>
                      {place && <span className={`inline-flex min-w-0 max-w-full items-center gap-0.5 rounded px-1.5 text-10 font-semibold leading-[14px] text-white ${at.pill}`}><MapPin size={9} className="shrink-0" /><span className="truncate">{place}</span></span>}
                      <span className={`shrink-0 ${slim('xl:max-2xl:hidden')}`}>{x.TokenMinutes} min</span>
                      {pause && <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-amber-800"><Coffee size={10} className="shrink-0" />{pause}</span>}
                    </p>
                  </div>
                  <span className="shrink-0 text-center leading-none text-ink-800">
                    <b className="block text-15 font-extrabold tabular-nums">{n}</b><span className="text-9 font-medium">{n === 1 ? 'token' : 'tokens'}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <span className="flex-1 rounded-lg border border-dashed border-ink-200 px-2 py-1 text-center text-12 text-ink-500">Closed</span>}
      </div>
    );
  };

  const copyPicker = (d, up) => (
    <div className={`absolute right-0 z-30 w-56 rounded-xl border border-ink-200 bg-white p-3 text-sm shadow-elevated ${up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}>
      <div className="mb-2 text-xs font-semibold text-ink-700">Copy {FULL_DAY[d]} timing to</div>
      <label className="flex items-center gap-2 border-b border-ink-100 pb-2 text-xs font-medium">
        <input type="checkbox" checked={copyTo.length === DAYS.length - 1}
          onChange={(e) => setCopyTo(e.target.checked ? DAYS.filter((x) => x !== d) : [])} /> All other days
      </label>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {DAYS.filter((x) => x !== d).map((x) => (
          <label key={x} className={`flex cursor-pointer items-center justify-center gap-1 rounded-md border py-1 text-xs ${copyTo.includes(x) ? 'border-brand-500 bg-brand-50 font-medium text-brand-700' : 'border-ink-200 text-ink-600 hover:border-ink-300'}`}>
            <input type="checkbox" className="sr-only" checked={copyTo.includes(x)}
              onChange={(e) => setCopyTo(e.target.checked ? DAYS.filter((y) => y === x || copyTo.includes(y)) : copyTo.filter((y) => y !== x))} /> {x}
          </label>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-1.5">
        <button type="button" className="rounded-md px-2.5 py-1 text-xs text-ink-500 hover:bg-ink-50" onClick={() => setCopyFrom(null)}>Cancel</button>
        <button type="button" disabled={!copyTo.length} onClick={applyCopy}
          className="rounded-md bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-700 disabled:bg-ink-200">Apply</button>
      </div>
    </div>
  );

  // One doctor's time slot in the editor: branch and doctor, timing and break. i = 0 for the first doctor.
  const editSlot = (d, row, i) => {
    const session = f[d][row.key]; const r = i ? session.more[i - 1] : session;
    const change = (patch) => setSlot(d, row.key, i, patch);
    const label = `${row.session}${i ? ` ${i + 1}` : ''}`;
    // Doctors already chosen in this session's other time slots are left out of the list.
    const taken = [session, ...session.more].filter((_, j) => j !== i).map((x) => x.DoctorId);
    // A doctor's Evening may only start once the same doctor's Morning that day has ended.
    const eveMin = row.session === 'Evening'
      ? slotsIn(f[d]['Clinic|Morning']).filter((m) => sameDoctor(m, r)).map((m) => m.ToTime).sort((x, y) => toMin(y) - toMin(x))[0] : undefined;
    const line = 'grid grid-cols-2 items-center gap-x-2 gap-y-0.5 sm:grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)]';
    return (
      <div key={i} role="group" aria-label={`${row.session} doctor ${i + 1}`} className={`space-y-1.5 ${i ? 'border-t border-dashed border-ink-200 pt-2' : ''}`}>
        {session.more.length > 0 && (
          <div className="flex items-center gap-2 text-12">
            <b className="whitespace-nowrap font-semibold text-teal-800">Doctor {i + 1}</b>
            <span className="whitespace-nowrap text-ink-500 max-sm:hidden">{countTokens({ ...r, on: true })} tokens</span>
            <button type="button" onClick={() => removeDoctor(d, row.key, i)} className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline"><Trash2 size={11} /> Remove</button>
            {minutesBox(r, change)}
          </div>
        )}
        {/* The doctor list holds the doctors of the picked branch (Staff Registration) */}
        <div className={line}>
          <span className="col-span-2 text-12 leading-tight text-ink-600 sm:col-span-1">{branches.length > 0 ? 'Branch & Doctor' : 'Doctor'}</span>
          {branches.length > 0 && (
            <Select aria-label={`${label} branch`} className="min-w-0" value={r.BranchId}
              onChange={(e) => { const doc = doctorOf(r.DoctorId); change({ BranchId: e.target.value, ...(doc && !worksAt(doc, e.target.value) ? { DoctorId: '' } : {}) }); }}>
              <option value="">Any branch</option>
              {branches.map((b) => <option key={b.BranchId} value={b.BranchId}>{b.BranchName}</option>)}
            </Select>
          )}
          <Select aria-label={`${label} doctor`} className={`min-w-0 ${branches.length > 0 ? '' : 'col-span-2'} ${session.more.length > 0 && !r.DoctorId ? '!border-red-400' : ''}`} value={r.DoctorId} onChange={(e) => change({ DoctorId: e.target.value })}>
            <option value="">{session.more.length > 0 ? 'Choose doctor' : 'Any doctor'}</option>
            {doctors.filter((x) => worksAt(x, r.BranchId) && (String(x.EmployeeId) === r.DoctorId || !taken.includes(String(x.EmployeeId)))).map((x) => <option key={x.EmployeeId} value={x.EmployeeId}>{x.Name}</option>)}
          </Select>
        </div>
        <div className={line}>
          <span className="col-span-2 text-12 text-ink-600 sm:col-span-1">Timing</span>
          <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime) || (eveMin && toMin(r.FromTime) < toMin(eveMin))} min={eveMin} max={eveMin && '23:50'} value={r.FromTime}
            onChange={(v) => change({ FromTime: v, ...(eveMin && toMin(r.ToTime) <= toMin(v) ? { ToTime: addMin(v, 5) } : {}) })} />
          <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime)} min={eveMin && addMin(r.FromTime, 5)} max={eveMin && '23:55'} value={r.ToTime}
            onChange={(v) => change({ ToTime: v })} />
        </div>
        <div className={line}>
          <span className="col-span-2 text-12 text-ink-600 sm:col-span-1">Break</span>
          <TimeInput12 optional invalid={breakBad(r)} min={r.FromTime} max={addMin(r.ToTime, -5)} value={r.BreakFrom}
            onChange={(v) => change({ BreakFrom: v, ...(r.BreakTo && toMin(r.BreakTo) <= toMin(v) ? { BreakTo: addMin(v, 5) } : {}) })} />
          <TimeInput12 optional invalid={breakBad(r)} min={addMin(r.BreakFrom || r.FromTime, 5)} max={r.ToTime} value={r.BreakTo}
            onChange={(v) => change({ BreakTo: v })} />
        </div>
      </div>
    );
  };
  const minutesBox = (r, change) => (
    <label className="ml-auto flex items-center gap-1.5 whitespace-nowrap text-12 text-ink-600">
      <input type="number" min="5" max="240" step="5" title="Minutes per token" value={r.TokenMinutes}
        onChange={(e) => change({ TokenMinutes: e.target.value })} className="input !w-14 !px-1.5 text-center" /> min / token
    </label>
  );

  // Editor of one session: switch, minutes per token, and the time slot of each doctor.
  const editSession = (d, row) => {
    const r = f[d][row.key]; const L = ROW_LOOK[row.key]; const Icon = L.icon;
    return (
      <div key={row.key} className="space-y-1.5 rounded-lg border border-ink-100 bg-white p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${r.on ? L.dot : 'bg-ink-100 text-ink-400'}`}><Icon size={14} /></span>
          <span className="text-13 font-semibold text-ink-800">{L.label}</span>
          <button type="button" role="switch" aria-checked={r.on} title={`${r.on ? 'Close' : 'Open'} ${L.label} on ${FULL_DAY[d]}`} onClick={() => set(d, row.key, { on: !r.on })}
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${r.on ? 'bg-brand-600' : 'bg-ink-200 hover:bg-ink-300'}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${r.on ? 'left-[18px]' : 'left-0.5'}`} />
          </button>
          {r.on && othersOpen(d, row.key) > 0 && (
            <button type="button" onClick={() => copySession(d, row.key)} title={`Use this ${L.label} timing on every open day`} className="inline-flex items-center gap-1 text-11 font-medium text-brand-700 hover:underline">
              <Copy size={11} /> All open days
            </button>
          )}
          {r.on ? !r.more.length && minutesBox(r, (patch) => set(d, row.key, patch)) : <span className="ml-auto text-12 italic text-ink-500">Closed</span>}
        </div>
        {r.on && [r, ...r.more].map((_, i) => editSlot(d, row, i))}
        {/* Offered while a doctor is left to add */}
        {r.on && doctors.length > r.more.length + 1 && (
          <button type="button" onClick={() => addDoctor(d, row.key)} title="Another doctor in this session, at the same or a different time"
            className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-teal-300 py-0.5 text-12 font-semibold text-teal-700 hover:bg-teal-50"><Plus size={13} /> Add doctor</button>
        )}
      </div>
    );
  };

  // Colour key: the week's tokens of each branch and doctor in the schedule.
  const weekSlots = DAYS.flatMap((d) => ROWS.flatMap((row) => slotsIn(f[d][row.key])));
  const weekOf = (key, id) => weekSlots.filter((x) => x[key] === String(id)).reduce((n, x) => n + countTokens(x), 0);
  const keyList = [
    ...branches.map((b) => ({ id: `b${b.BranchId}`, name: b.BranchName, n: weekOf('BranchId', b.BranchId), icon: <span className={`grid h-4 w-4 place-items-center rounded text-white ${branchTone(b.BranchId).pill}`}><MapPin size={10} /></span> })),
    ...doctors.map((x) => ({ id: `d${x.EmployeeId}`, name: x.Name, n: weekOf('DoctorId', x.EmployeeId), icon: <span className={`grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br text-9 font-bold text-white ${doctorTone(x.EmployeeId).badge}`}>{initials(x.Name).slice(0, 1)}</span> })),
  ].filter((x) => x.n > 0);

  // On computers the Morning and Evening totals are in the heading row of the list.
  const stats = [
    ['Open days', `${openDays} of 7`, CalendarDays, 'bg-teal-50 text-teal-700'],
    ['Morning', total('Clinic|Morning'), Sun, 'bg-amber-50 text-amber-600'],
    ['Evening', total('Clinic|Evening'), Sunset, 'bg-indigo-50 text-indigo-600'],
  ];

  return (
    <div className="w-full">
      <PageHeader title="Token Generation" subtitle="Set each day's Morning and Evening timing, branch and doctor. Patients are booked in Appointment › Booking." />

      <div className="card !pt-3 !pb-0">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="section-title">Day-wise Token Schedule</h2>
          <ul aria-label="Tokens per week by branch and doctor" className="mr-auto flex min-w-0 flex-wrap items-center gap-1.5">
            {keyList.map((x) => (
              <li key={x.id} title={`${x.name}: ${x.n} tokens a week`} className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-white py-0.5 pl-1 pr-2 text-11 text-ink-700">{x.icon}{x.name} <b className="tabular-nums text-ink-900">{x.n}</b></li>
            ))}
          </ul>
          {stats.map(([label, v, Icon, tone]) => (
            <span key={label} className={`inline-flex items-center gap-1.5 text-12 text-ink-600 ${label === 'Open days' ? '' : 'lg:hidden'}`}>
              <span className={`grid h-6 w-6 place-items-center rounded-md ${tone}`}><Icon size={13} /></span>{label} <b className="text-sm tabular-nums text-ink-900">{v}</b>
            </span>
          ))}
        </div>

        <div className={`grid gap-4 ${editDay ? 'xl:grid-cols-[minmax(0,1fr)_25rem]' : ''}`}>
          {/* The week, one line per day */}
          <div className="self-start rounded-xl border border-ink-200 shadow-sm">
            <div className={`hidden rounded-t-[11px] bg-gradient-to-r from-brand-800 to-teal-700 px-3 py-1 text-12 font-semibold text-white ${rowCols}`}>
              <span>Day</span>
              <span className="flex items-center gap-1.5"><Sun size={14} className="text-amber-300" /> Morning <span className="rounded-full bg-white/20 px-2 text-11 tabular-nums">{total('Clinic|Morning')} tokens</span></span>
              <span className="flex items-center gap-1.5"><Sunset size={14} className="text-indigo-200" /> Evening <span className="rounded-full bg-white/20 px-2 text-11 tabular-nums">{total('Clinic|Evening')} tokens</span></span>
              <span className="text-center">Total</span><span />
            </div>
            {DAYS.map((d, i) => {
              const open = dayOpen(d); const on = editDay === d; const bad = errors.some((e) => e.startsWith(`${d} `));
              return (
                <div key={d} className={`flex flex-wrap items-center gap-x-3 gap-y-1 relative border-b border-ink-100 px-3 py-0.5 transition-colors last:rounded-b-xl last:border-0 max-lg:py-2 ${rowCols} ${on ? 'bg-brand-50' : d === TODAY ? 'bg-sky-50/60' : 'hover:bg-ink-50/60'}`}>
                  <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${open ? DAY_TONE[d].solid : 'bg-ink-200'} ${i === DAYS.length - 1 ? 'rounded-bl-xl' : ''}`} />
                  <span className="order-1 mr-auto flex items-center gap-1.5 text-13 font-semibold text-ink-800 lg:order-none lg:mr-0">
                    <span aria-hidden="true" className={`grid h-7 w-9 shrink-0 place-items-center rounded-lg text-10 max-sm:hidden font-bold uppercase tracking-wide ${slim('xl:max-2xl:hidden')} ${open ? `${DAY_TONE[d].solid} text-white shadow-sm` : 'bg-ink-100 text-ink-500'}`}>{d}</span>
                    <span className="leading-tight">{FULL_DAY[d]}{d === TODAY && <span className="block text-10 font-semibold text-sky-700">Today</span>}</span>
                    {bad ? <AlertCircle size={14} className="text-red-600" aria-label="Timing needs a correction" />
                      : dayChanged(d) && <span title="Unsaved changes" className="h-2 w-2 rounded-full bg-amber-500" />}
                  </span>
                  {ROWS.map((row) => sessionCell(d, row))}
                  <span title={`${dayTokens(d)} tokens on ${FULL_DAY[d]}`} className={`order-2 justify-self-center rounded-lg px-2 py-0.5 text-center text-sm font-extrabold tabular-nums lg:order-none ${open ? DAY_TONE[d].soft : 'bg-ink-100 text-ink-500'}`}>{dayTokens(d)}</span>
                  <div className="relative order-3 flex items-center gap-1 lg:order-none" data-copy-picker>
                    <button type="button" onClick={() => setEditDay(on ? null : d)} title={on ? 'Close the editor' : `Edit ${FULL_DAY[d]}'s timing`}
                      className={`${iconBtn} w-[4.25rem] justify-center ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50'}`}>
                      {on ? <><Check size={12} /> Done</> : <><Pencil size={12} /> Edit</>}
                    </button>
                    <button type="button" onClick={() => openCopy(d)} title={`Copy ${FULL_DAY[d]}'s timing to other days`} aria-label={`Copy ${FULL_DAY[d]}'s timing to other days`}
                      className={`${iconBtn} ${copyFrom === d ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-200 bg-white text-brand-700 hover:bg-brand-50'}`}><Copy size={13} /></button>
                    {open && (
                      <button type="button" onClick={() => deleteDay(d)} title={`Delete ${FULL_DAY[d]}'s timing (make it a holiday)`} aria-label={`Delete ${FULL_DAY[d]}'s timing`}
                        className={`${iconBtn} border-ink-200 bg-white text-red-600 hover:border-red-200 hover:bg-red-50`}><Trash2 size={13} /></button>
                    )}
                    {copyFrom === d && copyPicker(d, i > 3)}
                  </div>
                </div>
              );
            })}
          </div>

          {editDay && (
            <section aria-label={`${FULL_DAY[editDay]} timing`} className="order-first space-y-2 self-start rounded-xl border border-brand-200 bg-brand-50/40 p-2.5 xl:order-none">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-ink-900">{FULL_DAY[editDay]}</h3>
                <span className="text-12 text-ink-600"><b className="tabular-nums text-ink-900">{dayTokens(editDay)}</b> tokens</span>
              </div>
              <div className="grid items-start gap-2 lg:max-xl:grid-cols-2">{ROWS.map((row) => editSession(editDay, row))}</div>
            </section>
          )}
        </div>

        {/* Save bar stays in view at the bottom of the screen */}
        <div className="sticky -bottom-20 z-20 max-lg:!pr-20 lg:-bottom-4 -mx-4 mt-3 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-ink-100 bg-white/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
          {errors.length > 0 ? <span title={errors.join('\n')} className="mr-auto inline-flex items-center gap-1.5 text-xs font-medium text-red-700"><AlertCircle size={13} /> {errors[0]}{errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}</span>
            : !hasSaved ? <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-amber-700"><CalendarOff size={13} /> Not saved yet: save the schedule to start booking.</span>
              : changed && <span className="mr-auto text-xs font-medium text-amber-700">You have unsaved changes</span>}
          <span className="mr-2 text-sm text-ink-600">Total per week <span className="ml-1 text-lg font-bold tabular-nums text-ink-900">{weekTotal}</span> tokens</span>
          {changed && <Button variant="secondary" icon={RotateCcw} onClick={() => setF(toForm(saved))}>Cancel</Button>}
          <Button icon={Save} loading={busy} onClick={save} disabled={(hasSaved && !changed) || errors.length > 0}>Save</Button>
        </div>
      </div>
    </div>
  );
}
