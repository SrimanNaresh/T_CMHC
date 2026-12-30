// Parts shared by the Admin and Reception dashboards, so both always show the same day and the same numbers.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, CalendarCheck, CalendarDays, CheckCircle2, Clock, Receipt, Search, Stethoscope } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { useAuth } from '../lib/auth';
import { MENU, TONES, canSee } from '../lib/menu';
import { fDate, fTime, today } from '../lib/fmt';
import { bookedNo } from '../lib/sessions';
import { useToast } from './ui';

// Where a patient is in today's visit, in order. k = the screen that handles that step.
export const STAGES = [
  { label: 'To Arrive', icon: Clock, k: 'confirmPatient', to: '/booking/confirm', box: 'bg-brand-50 text-brand-700' },
  { label: 'Vitals Pending', icon: Activity, k: 'vitals', to: '/booking/vitals', box: 'bg-rose-50 text-rose-700' },
  { label: 'See Doctor', icon: Stethoscope, k: 'examine', to: '/doctor/examine', box: 'bg-violet-50 text-violet-700' },
  { label: 'Billing', icon: Receipt, k: 'billing', to: '/billing/patient', box: 'bg-amber-50 text-amber-800' },
  { label: 'Completed', icon: CheckCircle2, box: 'bg-emerald-50 text-emerald-700' },
];
const stageOf = (b) => {
  if (b.Status === 'Billed') return 4;
  if (b.Status !== 'Confirmed') return 3;
  if (!b.CheckInTime) return 0;
  return b.HasVitals ? 2 : 1;
};
const ABOUT = {
  patientRegistration: 'Register a patient', patientList: 'All registered patients', employee: 'Doctors and clinic staff',
  tokenGeneration: 'Set token days and timings', booking: 'Book a token in advance', swapAppointment: 'Change a date or token', confirmPatient: 'Mark patients as arrived',
  vitals: 'BP, pulse, weight and more', followUp: 'Patients due to come back', examine: 'Consult and prescribe',
  patientHistory: 'Past visits of a patient', billing: 'Bills and receipts', courier: 'Medicine parcels',
  clinic: 'Name, logo and WhatsApp', validity: 'Plan and expiry date', users: 'Manage login accounts', menuAccess: 'Grant screen permissions',
};
const RANGES = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 days']];
const REFRESH_MS = 60000;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dayOf = (b) => String(b.ConfirmTime).slice(0, 10);
export const rupees = (v) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const chip = 'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-12 font-semibold';

export const useSee = () => { const { screens } = useAuth(); return (k) => canSee(screens, k); };

// Today's visits and the bookings of the next 7 days. Read again every minute while the page is in view,
// so the desk and the doctor see the same day. `withFollowUps` also reads the follow-ups due today.
export function useClinicDay({ withFollowUps = false } = {}) {
  const toast = useToast();
  const see = useSee();
  const seePatients = ['booking', 'confirmPatient', 'vitals', 'examine', 'billing'].some(see);
  const [s, setS] = useState({ day: today(), d: null, list: null, followUps: null }); // list null = loading
  const told = useRef(false);
  const loadRef = useRef(() => {});

  useEffect(() => {
    let live = true;
    const load = () => {
      const day = today();
      return Promise.all([
        api.get('/dashboard'),
        seePatients ? api.get('/bookings', { params: { from: day, to: addDays(day, 7) } }) : null,
        withFollowUps ? api.get('/follow-ups', { params: { from: day, to: day } }) : null,
      ]).then(([a, b, f]) => {
        if (!live) return;
        setS({ day, d: a.data, list: (b?.data || []).filter((x) => x.Status !== 'Cancelled'), followUps: f?.data || [] });
        told.current = false;
      }).catch((e) => {
        if (!live) return;
        setS((o) => ({ ...o, list: o.list || [], followUps: o.followUps || [] }));
        if (!told.current) toast(errMsg(e), 'error');
        told.current = true;
      });
    };
    loadRef.current = load;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { live = false; clearInterval(t); };
  }, [seePatients, withFollowUps]); // eslint-disable-line react-hooks/exhaustive-deps

  const { day, list } = s;
  const all = (list || []).map((b) => ({ ...b, day: dayOf(b), stage: stageOf(b) }));
  // Patients still to be attended first, then by Token No.
  const visits = all.filter((b) => b.day === day)
    .sort((a, b) => (a.stage === 4) - (b.stage === 4) || (a.VisitTokenNo || 1e9) - (b.VisitTokenNo || 1e9) || String(a.ConfirmTime).localeCompare(String(b.ConfirmTime)) || a.BookingId - b.BookingId);
  // Bookings = tokens booked in advance (walk-ins are left out), by booked time.
  const booked = all.filter((b) => b.TokenNo || b.BookingType === 'Booking')
    .sort((a, b) => String(a.ConfirmTime).localeCompare(String(b.ConfirmTime)) || a.BookingId - b.BookingId);
  const tomorrow = addDays(day, 1);
  const inRange = { today: booked.filter((b) => b.day === day), tomorrow: booked.filter((b) => b.day === tomorrow), week: booked.filter((b) => b.day > day) };
  return { ...s, seePatients, visits, inRange, count: (i) => visits.filter((r) => r.stage === i).length, reload: () => loadRef.current() };
}

export const StageChip = ({ s }) => <span className={`${chip} ${STAGES[s].box}`}>{STAGES[s].label}</span>;
export const stageLink = (s, see) => (STAGES[s].to && see(STAGES[s].k) ? STAGES[s].to : null);

export function Empty({ title, note }) {
  return (
    <div className="py-8 text-center">
      <span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-sky-600"><CalendarCheck size={18} /></span>
      <p className="text-sm font-semibold text-ink-800">{title}</p>
      <p className="mt-0.5 text-13 text-ink-500">{note}</p>
    </div>
  );
}

// One patient line: token, name, time, doctor or branch, and where they are now.
export function PatientRow({ r, no, noTitle, when, extra, badge, to }) {
  const body = (
    <span className="flex items-center gap-3 px-2 py-1.5">
      <span title={noTitle} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-13 font-bold tabular-nums text-brand-800">{no || '–'}</span>
      <span className="min-w-0 flex-1 sm:flex-[1.3]">
        <span className="block truncate text-sm font-semibold leading-tight text-ink-900">{r.PatientName}</span>
        <span className="block truncate text-12 text-ink-500"><span className="sm:hidden">{when}</span><span className="max-sm:hidden">{[r.PatientCode, r.MobileNo].filter(Boolean).join(' · ')}</span></span>
      </span>
      <span className="min-w-0 flex-1 truncate text-13 tabular-nums text-ink-700 max-sm:hidden">{when}</span>
      <span className="min-w-0 flex-1 truncate text-13 text-ink-600 max-sm:hidden">{extra || '–'}</span>
      <span className="flex shrink-0 justify-end sm:w-32">{badge}</span>
    </span>
  );
  // A row with its own buttons is not a link as a whole.
  return <li>{to ? <Link to={to} className="block rounded-lg transition-colors hover:bg-brand-50/60">{body}</Link> : body}</li>;
}

export function Banner({ title, note, day, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-2xl bg-gradient-to-b from-slate-700 to-ink-900 px-5 py-3 text-white shadow-elevated">
      <h2 className="text-xl font-bold leading-tight">{title}</h2>
      <span className="inline-flex items-center gap-1.5 text-13 font-medium text-white/85"><CalendarDays size={14} />{new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      <span className="text-13 text-white/75 max-lg:hidden">{note}</span>
      {children}
    </div>
  );
}

export function StatTiles({ tiles }) {
  const see = useSee();
  return (
    <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:grid-cols-4">
      {tiles.map((t) => {
        const tone = TONES[t.tone];
        const body = (
          <div className="relative flex h-full items-center justify-between gap-1 overflow-hidden rounded-xl border border-ink-100 bg-white py-2 pl-3.5 pr-2.5 shadow-card transition-shadow group-hover:shadow-elevated">
            <span className={`absolute inset-y-0 left-0 w-1 ${tone.bar}`} />
            <span className="min-w-0">
              <span className="block text-12 font-medium leading-tight text-ink-500 xl:whitespace-nowrap">{t.label}</span>
              <span className={`mt-0.5 block truncate text-xl font-bold leading-tight tabular-nums tracking-tight text-ink-900 ${String(t.v ?? '').length > 6 ? 'max-sm:text-base' : ''}`}>{t.v ?? '—'}</span>
            </span>
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg max-[359px]:hidden ${tone.chip}`}><t.icon size={17} /></span>
          </div>
        );
        return see(t.k) ? <Link key={t.label} to={t.to} className="group rounded-xl">{body}</Link> : <div key={t.label}>{body}</div>;
      })}
    </div>
  );
}

export function TabBar({ label, tabs, tab, setTab }) {
  return (
    <div role="tablist" aria-label={label} className="mx-4 flex shrink-0 gap-1 border-b border-ink-100 pt-1">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
          className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition-colors max-sm:flex-1 max-sm:justify-center max-sm:px-1 max-sm:text-13 ${tab === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-ink-500 hover:text-ink-800'}`}>
          <t.icon size={15} className="max-sm:hidden" /><span className="max-sm:hidden">{t.label}</span><span className="sm:hidden">{t.short}</span>
          {t.n != null && <span className="rounded-full bg-ink-100 px-1.5 text-11 font-bold tabular-nums text-ink-600">{t.n}</span>}
        </button>
      ))}
    </div>
  );
}

export function BookingDetails({ inRange, day, range, setRange }) {
  const see = useSee();
  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        {RANGES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)}
            className={`rounded-lg px-2.5 py-1 text-13 font-semibold transition-colors ${range === id ? 'bg-brand-600 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'}`}>
            {label} <span className="tabular-nums">({inRange[id].length})</span>
          </button>
        ))}
        {see('booking') && <Link to="/booking/book" className="ml-auto inline-flex items-center gap-1 text-13 font-semibold text-brand-700 hover:underline max-sm:hidden">Book a token <ArrowRight size={13} /></Link>}
      </div>
      {inRange[range].length === 0
        ? <Empty title={range === 'today' ? 'No bookings for today' : range === 'tomorrow' ? 'No bookings for tomorrow' : 'No bookings in the next 7 days'} note="Tokens booked in advance show here." />
        : (
          <ul className="divide-y divide-ink-100">
            {inRange[range].map((r) => (
              <PatientRow key={r.BookingId} r={r} no={bookedNo(r)} noTitle="B-Token" when={range === 'week' ? `${fDate(r.day)} · ${fTime(r.ConfirmTime)}` : fTime(r.ConfirmTime)}
                extra={[r.BranchName, r.DoctorName].filter(Boolean).join(' · ')}
                badge={r.day === day ? <StageChip s={r.stage} /> : <span className={`${chip} bg-sky-50 text-sky-700`}>Booked</span>}
                to={r.day === day ? stageLink(r.stage, see) : see('booking') ? '/booking/book' : null} />
            ))}
          </ul>
        )}
    </>
  );
}

// Links to every screen the user may open. `first` = screen keys to list on top.
export function QuickActions({ first = [] }) {
  const see = useSee();
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const rank = (k) => (first.includes(k) ? first.indexOf(k) : first.length);
  const mine = MENU.flatMap((g) => g.items.filter((i) => see(i.key)).map((i) => ({ ...i, group: g.group, tone: TONES[g.tone], about: ABOUT[i.key] })))
    .sort((a, b) => rank(a.key) - rank(b.key));
  const actions = mine.filter((i) => !q || `${i.label} ${i.group} ${i.about}`.toLowerCase().includes(q));
  return (
    <section className="flex min-h-0 flex-col rounded-2xl border border-ink-100 bg-white p-3 shadow-card lg:max-xl:hidden lg:!overflow-hidden">
      <h3 className="mb-2 shrink-0 px-1 text-13 font-bold uppercase tracking-wide text-ink-500">Quick Actions</h3>
      <label className="relative mb-1.5 block shrink-0">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search pages…" aria-label="Search pages" className="input !pl-8" />
      </label>
      <ul className="fit-scroll flex-1 max-lg:grid max-lg:gap-x-2 sm:max-lg:grid-cols-2">
        {actions.map((i) => (
          <li key={i.key}>
            <Link to={i.path} className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-ink-50">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-white shadow-sm ${i.tone.grad}`}><i.icon size={15} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-13 font-semibold leading-tight text-ink-800">{i.label}</span>
                <span className="block truncate text-12 leading-tight text-ink-500">{i.about}</span>
              </span>
              <ArrowRight size={14} className="shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
            </Link>
          </li>
        ))}
        {actions.length === 0 && <li className="px-1.5 py-4 text-center text-13 text-ink-500">{mine.length ? `No page matches “${find.trim()}”.` : 'No screens given to you yet. Ask the administrator.'}</li>}
      </ul>
    </section>
  );
}
