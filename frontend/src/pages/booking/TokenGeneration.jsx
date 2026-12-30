import { useEffect, useState } from 'react';
import { Save, RotateCcw, Copy, Pencil, Trash2, Check, Sun, Sunset, Coffee, CalendarOff, AlertCircle, MapPin } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Button, PageHeader, Select, TimeInput12, useToast } from '../../components/ui';
import { useBranches } from '../../lib/branches';
import { fClock } from '../../lib/fmt';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// The rows of each day: a Morning and an Evening session.
const ROWS = [
  { key: 'Clinic|Morning', vt: 'Clinic', session: 'Morning', def: { FromTime: '09:00', ToTime: '13:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15', BranchId: '' } },
  { key: 'Clinic|Evening', vt: 'Clinic', session: 'Evening', def: { FromTime: '16:00', ToTime: '20:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15', BranchId: '' } },
];
const FULL_DAY = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const TODAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
// Icon and label for each session row.
const ROW_LOOK = {
  'Clinic|Morning': { icon: Sun, label: 'Morning', dot: 'bg-amber-100 text-amber-600' },
  'Clinic|Evening': { icon: Sunset, label: 'Evening', dot: 'bg-indigo-100 text-indigo-600' },
};

const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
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
const breakBad = (r) => { const e = rowError(r); return e.includes('break') || e.includes('Break'); };

// Saved rows -> { Mon: { 'Clinic|Morning': {on, FromTime, ...}, ... }, ... }. Missing timings are off, with defaults.
const toForm = (saved) => Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(ROWS.map((row) => {
  const r = saved?.days?.find((x) => x.DayName === d && (x.VisitType || 'Clinic') === row.vt && (x.Session || '') === row.session);
  return [row.key, r
    ? { on: true, FromTime: r.FromTime, ToTime: r.ToTime, BreakFrom: r.BreakFrom || '', BreakTo: r.BreakTo || '', TokenMinutes: String(r.TokenMinutes), BranchId: r.BranchId ? String(r.BranchId) : '' }
    : { on: false, ...row.def }];
}))]));

export default function TokenGeneration() {
  const toast = useToast();
  const [saved, setSaved] = useState(null);
  const [f, setF] = useState(toForm(null));
  const [busy, setBusy] = useState(false);
  const { active: branches } = useBranches(); // each session can be held at one branch
  const branchName = (id) => branches.find((b) => String(b.BranchId) === id)?.BranchName;
  // Day open in the editor beside the week. With nothing saved yet it starts on Monday.
  const [editDay, setEditDay] = useState(null);
  const loadSchedule = () => api.get('/token-schedule').then((r) => { setSaved(r.data); setF(toForm(r.data)); setEditDay(r.data?.days?.length ? null : 'Mon'); });
  useEffect(() => { loadSchedule(); }, []);

  const set = (d, k, patch) => setF({ ...f, [d]: { ...f[d], [k]: { ...f[d][k], ...patch } } });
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
      const days = DAYS.flatMap((d) => ROWS.filter((row) => f[d][row.key].on).map((row) => {
        const { on, ...r } = f[d][row.key];
        return { DayName: d, VisitType: row.vt, Session: row.session, ...r, TokenMinutes: Number(r.TokenMinutes) };
      }));
      await api.post('/token-schedule', { days });
      toast('Token schedule saved');
      loadSchedule();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  // Every problem in the form, in day order, e.g. "Mon Clinic Morning: the break must be between From and To".
  const errors = DAYS.flatMap((d) => {
    const out = ROWS.filter((row) => f[d][row.key].on).map((row) => {
      const e = rowError(f[d][row.key]);
      return e && `${d} ${[row.vt, row.session].filter(Boolean).join(' ')}: ${e}`;
    }).filter(Boolean);
    const mo = f[d]['Clinic|Morning']; const ev = f[d]['Clinic|Evening'];
    if (mo.on && ev.on && toMin(ev.FromTime) < toMin(mo.ToTime)) out.push(`${d} Clinic: Evening must start after Morning ends`);
    return out;
  });
  const total = (key) => DAYS.reduce((n, d) => n + countTokens(f[d][key]), 0);
  const weekTotal = ROWS.reduce((n, row) => n + total(row.key), 0);
  const changed = JSON.stringify(f) !== JSON.stringify(toForm(saved));
  const hasSaved = !!saved?.days?.length;
  const dayChanged = (d) => hasSaved && JSON.stringify(f[d]) !== JSON.stringify(toForm(saved)[d]);
  const dayOpen = (d) => ROWS.some((row) => f[d][row.key].on);

  const dayTokens = (d) => ROWS.reduce((n, row) => n + countTokens(f[d][row.key]), 0);
  const openDays = DAYS.filter(dayOpen).length;
  const iconBtn = 'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors';
  const rowCols = 'lg:grid lg:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)_56px_150px] lg:items-center lg:gap-3';

  // One session of a day in the week list: its timing, and below it the branch, minutes per token and break.
  const sessionCell = (d, row) => {
    const r = f[d][row.key]; const L = ROW_LOOK[row.key]; const Icon = L.icon;
    const place = branchName(r.BranchId);
    const pause = r.BreakFrom && `${fClock(r.BreakFrom)} – ${fClock(r.BreakTo)}`;
    return (
      <div key={row.key} className="order-4 flex min-w-0 basis-full items-center gap-2 text-13 lg:order-none">
        <Icon size={15} aria-label={L.label} className={`shrink-0 ${!r.on ? 'text-ink-300' : row.session === 'Morning' ? 'text-amber-500' : 'text-indigo-500'}`} />
        {r.on ? (
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium tabular-nums text-ink-800">{fClock(r.FromTime)} – {fClock(r.ToTime)}</p>
            <p title={[place, `${r.TokenMinutes} min per token`, pause && `Break ${pause}`].filter(Boolean).join(' · ')} className="flex items-center gap-1.5 whitespace-nowrap text-11 text-ink-500">
              {place && <span className="inline-flex min-w-0 items-center gap-0.5 font-semibold text-sky-700"><MapPin size={10} className="shrink-0" /><span className="truncate">{place}</span></span>}
              <span className="shrink-0">{r.TokenMinutes} min</span>
              {pause && <span className="inline-flex min-w-0 items-center gap-0.5 text-amber-800"><Coffee size={10} className="shrink-0" /><span className="truncate">{pause}</span></span>}
            </p>
          </div>
        ) : <span className="text-12 italic text-ink-500">Closed</span>}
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

  // Editor of one session: switch, minutes per token, timing and break.
  const editSession = (d, row) => {
    const r = f[d][row.key]; const L = ROW_LOOK[row.key]; const Icon = L.icon;
    // Clinic Evening may only start once that day's Morning (if open) has ended.
    const morning = f[d]['Clinic|Morning'];
    const eveMin = row.key === 'Clinic|Evening' && morning.on ? morning.ToTime : undefined;
    const line = 'grid grid-cols-2 items-center gap-x-2 gap-y-0.5 sm:grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)]';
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
          {r.on ? (
            <label className="ml-auto flex items-center gap-1.5 text-12 text-ink-600">
              <input type="number" min="5" max="240" step="5" title="Minutes per token" value={r.TokenMinutes}
                onChange={(e) => set(d, row.key, { TokenMinutes: e.target.value })} className="input !w-14 !px-1.5 text-center" /> min / token
            </label>
          ) : <span className="ml-auto text-12 italic text-ink-500">Closed</span>}
        </div>
        {r.on && (
          <>
            {branches.length > 0 && (
              <label className={line}>
                <span className="col-span-2 text-12 text-ink-600 sm:col-span-1">Branch</span>
                <Select aria-label={`${L.label} branch`} className="col-span-2 min-w-0" value={r.BranchId} onChange={(e) => set(d, row.key, { BranchId: e.target.value })}>
                  <option value="">Any branch</option>
                  {branches.map((b) => <option key={b.BranchId} value={b.BranchId}>{b.BranchName}</option>)}
                </Select>
              </label>
            )}
            <div className={line}>
              <span className="col-span-2 text-12 text-ink-600 sm:col-span-1">Timing</span>
              <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime) || (eveMin && toMin(r.FromTime) < toMin(eveMin))} min={eveMin} max={eveMin && '23:50'} value={r.FromTime}
                onChange={(v) => set(d, row.key, { FromTime: v, ...(eveMin && toMin(r.ToTime) <= toMin(v) ? { ToTime: addMin(v, 5) } : {}) })} />
              <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime)} min={eveMin && addMin(r.FromTime, 5)} max={eveMin && '23:55'} value={r.ToTime}
                onChange={(v) => set(d, row.key, { ToTime: v })} />
            </div>
            <div className={line}>
              <span className="col-span-2 text-12 text-ink-600 sm:col-span-1">Break</span>
              <TimeInput12 optional invalid={breakBad(r)} min={r.FromTime} max={addMin(r.ToTime, -5)} value={r.BreakFrom}
                onChange={(v) => set(d, row.key, { BreakFrom: v, ...(r.BreakTo && toMin(r.BreakTo) <= toMin(v) ? { BreakTo: addMin(v, 5) } : {}) })} />
              <TimeInput12 optional invalid={breakBad(r)} min={addMin(r.BreakFrom || r.FromTime, 5)} max={r.ToTime} value={r.BreakTo}
                onChange={(v) => set(d, row.key, { BreakTo: v })} />
            </div>
          </>
        )}
      </div>
    );
  };

  const stats = [['Open days', `${openDays} of 7`], ['Morning', total('Clinic|Morning')], ['Evening', total('Clinic|Evening')]];

  return (
    <div className="w-full">
      <PageHeader title="Token Generation" subtitle="Set each day's Morning and Evening timing and branch. Patients are booked in Appointment › Booking." />

      <div className="card !pt-3 !pb-0">
        <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1">
          <h2 className="section-title mr-auto">Day-wise Token Schedule</h2>
          {stats.map(([label, v]) => <span key={label} className="text-12 text-ink-500">{label} <b className="ml-0.5 text-sm tabular-nums text-ink-900">{v}</b></span>)}
        </div>

        <div className={`grid gap-4 ${editDay ? 'xl:grid-cols-[minmax(0,1fr)_25rem]' : ''}`}>
          {/* The week, one line per day */}
          <div className="self-start rounded-xl border border-ink-200">
            <div className={`hidden rounded-t-xl border-b border-ink-200 bg-ink-50 px-3 py-1 text-11 font-semibold text-ink-600 ${rowCols}`}>
              <span>Day</span><span>Morning</span><span>Evening</span><span className="text-right">Tokens</span><span />
            </div>
            {DAYS.map((d, i) => {
              const open = dayOpen(d); const on = editDay === d; const bad = errors.some((e) => e.startsWith(`${d} `));
              return (
                <div key={d} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ink-100 px-3 py-1 last:rounded-b-xl last:border-0 ${rowCols} ${on ? 'bg-brand-50' : 'hover:bg-ink-50/60'}`}>
                  <span className="order-1 mr-auto flex items-center gap-1.5 text-13 font-semibold text-ink-800 lg:order-none lg:mr-0">
                    {FULL_DAY[d]}
                    {d === TODAY && <span className="rounded-full bg-sky-100 px-1.5 text-10 font-semibold text-sky-800">Today</span>}
                    {bad ? <AlertCircle size={14} className="text-red-600" aria-label="Timing needs a correction" />
                      : dayChanged(d) && <span title="Unsaved changes" className="h-2 w-2 rounded-full bg-amber-500" />}
                  </span>
                  {ROWS.map((row) => sessionCell(d, row))}
                  <span className={`order-2 text-right text-sm font-bold tabular-nums lg:order-none ${open ? 'text-brand-700' : 'text-ink-300'}`}>{dayTokens(d)}</span>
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
              {ROWS.map((row) => editSession(editDay, row))}
            </section>
          )}
        </div>

        {/* Save bar stays in view at the bottom of the screen */}
        <div className="sticky bottom-0 z-20 -mx-4 mt-3 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-ink-100 bg-white/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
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
