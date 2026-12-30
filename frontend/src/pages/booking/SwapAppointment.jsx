import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Printer, RefreshCw, Search, UserRound } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { bookedNo, byDoctor, tokenName } from '../../lib/sessions';
import { canSwap, timePassed } from '../../lib/swap';
import { useDoctorTone } from '../../lib/tones';
import { printSlips } from '../../lib/tokenSlip';
import SessionBranch from '../../components/SessionBranch';
import { addDays, fClock, fDate, fTime, isoDate, today } from '../../lib/fmt';
import { Badge, Button, Input, PageHeader, STATUS_COLOR, useToast } from '../../components/ui';

// A framed panel; on phones the card itself is the frame, so the width is not lost twice.
const PANEL = 'min-w-0 sm:rounded-xl sm:border sm:border-ink-100 sm:bg-ink-50/40 sm:px-3 sm:py-2';
const SHOWN = 100; // patients listed at once; the filter finds the rest
const futureDate = (d) => (d && d >= today() ? d : today());
const slotsOf = (day) => (day?.groups || []).flatMap((g) => g.slots.map((s) => ({ ...s, VisitType: g.VisitType })));
const passedOn = (day, s) => timePassed(`${day.date} ${s.Time}`);
const ACTION = 'flex-1 justify-center !px-2 !text-13 sm:flex-none sm:!px-4 sm:!text-sm [&>svg]:hidden sm:[&>svg]:block';
const ARROW = 'grid h-8 w-7 shrink-0 place-items-center rounded-lg border border-ink-200 bg-white text-ink-600 hover:border-brand-400 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40';
const freeIn = (day) => slotsOf(day).filter((s) => !s.Booking && !passedOn(day, s)).length;
// Why a booking cannot be changed any more, or nothing.
const closedNote = (bk) => (canSwap(bk) ? null : bk.Status === 'Confirmed' ? 'Arrived' : bk.Status);

// Changes a booked appointment: find the patient, see the booking, pick another date and token, confirm.
// A free token moves the patient there; a token booked by someone else makes the two patients exchange.
// Booking › Swap Appointment opens it with the patient already picked (location.state = { bookingId }).
export default function SwapAppointment() {
  const toast = useToast();
  const { clinic } = useAuth();
  const wanted = useRef(useLocation().state?.bookingId);
  const [q, setQ] = useState({ name: '', mobile: '' });
  const [rows, setRows] = useState(null); // booked appointments, today or later
  const [bk, setBk] = useState(null); // the appointment being changed
  const [start, setStart] = useState(today()); // first of the seven days shown
  const [date, setDate] = useState(today());
  const [week, setWeek] = useState({}); // date -> that day's tokens
  const [pick, setPick] = useState(null); // the new token
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0); // redraws as the clock moves, so today's tokens close at their time
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);

  const choose = (r) => {
    const d = futureDate(isoDate(r.ConfirmTime));
    setBk(r); setPick(null); setStart(d); setDate(d);
  };

  useEffect(() => {
    api.get('/bookings', { params: { from: today() } }).then((r) => {
      const list = r.data.filter((x) => x.Status !== 'Cancelled').sort((x, y) => String(x.ConfirmTime).localeCompare(String(y.ConfirmTime)));
      setRows(list);
      const first = wanted.current && list.find((x) => x.BookingId === wanted.current && canSwap(x));
      wanted.current = null;
      if (first) choose(first);
    }).catch((e) => { setRows([]); toast(errMsg(e), 'error'); });
  }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  useEffect(() => {
    if (!bk) return undefined;
    let live = true; // ignore late answers for the days shown before
    setWeek({});
    Promise.all(days.map((d) => api.get('/tokens', { params: { date: d } }).then((r) => [d, r.data])))
      .then((all) => live && setWeek(Object.fromEntries(all)))
      .catch((e) => live && toast(errMsg(e), 'error'));
    return () => { live = false; };
  }, [bk?.BookingId, start, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (d) => { const f = futureDate(d); setDate(f); setPick(null); if (!days.includes(f)) setStart(f); };
  const page = (n) => { const f = futureDate(addDays(start, n * 7)); setStart(f); setDate(f); setPick(null); };

  const confirm = async (print) => {
    setBusy(true);
    try {
      const other = pick.Booking;
      if (other) {
        const r = (await api.put(`/bookings/${bk.BookingId}/swap`, { WithBookingId: other.BookingId })).data;
        toast(`Swapped: ${r.booking.PatientName} is now token ${bookedNo(r.booking)}, ${r.other.PatientName} token ${bookedNo(r.other)}`);
        if (print) {
          const old = (await api.get('/tokens', { params: { date: isoDate(r.other.ConfirmTime) } })).data;
          printSlips(clinic, [{ data: week[date], slot: pick, bk: r.booking }, { data: old, slot: slotsOf(old).find((s) => s.TokenNo === r.other.TokenNo), bk: r.other }]);
        }
      } else {
        const r = (await api.put(`/bookings/${bk.BookingId}/move`, { Date: date, VisitType: pick.VisitType, TokenNo: pick.TokenNo })).data;
        toast(`${r.PatientName} confirmed: ${tokenName(pick)}, ${fDate(date)} ${fClock(pick.Time)}`);
        if (print) printSlips(clinic, [{ data: week[date], slot: pick, bk: r }]);
      }
      setBk(null);
    } catch (e) { toast(errMsg(e), 'error'); } finally {
      // Also after a refusal: another desk may have taken the token.
      setPick(null); setReload((n) => n + 1); setBusy(false);
    }
  };

  const name = q.name.trim().toLowerCase();
  const found = (rows || []).filter((r) => (!name || String(r.PatientName).toLowerCase().includes(name)) && (!q.mobile || String(r.MobileNo || '').includes(q.mobile)));
  const day = week[date];
  const other = pick?.Booking;
  const ready = pick && day && !passedOn(day, pick) && !(other && timePassed(bk.ConfirmTime));

  return (
    <div className="fit w-full">
      <PageHeader title="Swap Appointment" subtitle="Find the patient, then pick another date and token" />
      <div className="card fit-box !pt-3 !pb-3">
        <div className="fit-scroll grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(300px,2fr)_3fr]">
          <section aria-label="Patient" className={PANEL}>
            <Heading no={1} title="Patient">
              {bk
                ? <button type="button" className="text-12 font-semibold text-brand-700 hover:underline" onClick={() => { setBk(null); setPick(null); }}>Change patient</button>
                : <button type="button" aria-label="Refresh" title="Refresh" className="grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-white hover:text-brand-700" onClick={() => setReload((n) => n + 1)}><RefreshCw size={14} /></button>}
            </Heading>
            {bk ? <BookingDetails bk={bk} /> : (
              <>
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <Input aria-label="Patient name" placeholder="Patient name" value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} />
                  <Input aria-label="Mobile number" placeholder="Mobile number" inputMode="numeric" maxLength={10} value={q.mobile} onChange={(e) => setQ({ ...q, mobile: e.target.value.replace(/\D/g, '') })} />
                </div>
                {!rows && <p className="py-6 text-center text-13 text-ink-400">Loading patients…</p>}
                {rows && !found.length && <p className="py-6 text-center text-13 text-ink-500">{rows.length ? 'No booking matches this name and mobile.' : 'No bookings from today onwards.'}</p>}
                <div className="max-h-[max(16rem,calc(100dvh-20rem))] space-y-1.5 overflow-y-auto pr-1 lg:max-h-[calc(100vh-24rem)]">
                  {found.slice(0, SHOWN).map((r) => {
                    const closed = closedNote(r);
                    return (
                      <button key={r.BookingId} type="button" disabled={!!closed} onClick={() => choose(r)}
                        className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left ${closed ? 'cursor-not-allowed border-ink-200 bg-ink-50 text-ink-400' : 'border-ink-200 bg-white text-ink-800 hover:border-brand-400 hover:bg-brand-50'}`}>
                        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md text-13 font-bold tabular-nums ${closed ? 'bg-ink-100' : 'bg-sky-600 text-white'}`} title="Token No">{bookedNo(r) || '–'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-13 font-semibold">{r.PatientName}</span>
                          <span className={`block truncate text-11 ${closed ? '' : 'text-ink-500'}`}>{[r.MobileNo || r.PatientCode, r.DoctorName].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="shrink-0 text-right text-11">
                          <span className="block font-semibold">{fDate(r.ConfirmTime)}</span>
                          <span className="block">{closed ? <b className="uppercase">{closed}</b> : fTime(r.ConfirmTime)}</span>
                        </span>
                      </button>
                    );
                  })}
                  {found.length > SHOWN && <p className="py-1 text-center text-11 text-ink-500">Showing the first {SHOWN} of {found.length}. Type a name or mobile to find the rest.</p>}
                </div>
              </>
            )}
          </section>

          <section aria-label="New date and token" className={`${PANEL} border-t border-ink-100 pt-2 ${bk ? '' : 'hidden sm:block'}`}>
            <Heading no={2} title="New token">
              {bk && (
                <span className="flex min-w-0 items-center gap-1">
                  <button type="button" aria-label="Earlier dates" title="Earlier dates" disabled={start <= today()} onClick={() => page(-1)} className={ARROW}><ChevronLeft size={16} /></button>
                  <Input type="date" aria-label="New date" className="!w-[8.5rem] min-w-0 !px-2 max-[359px]:!px-1 max-[359px]:!text-11 sm:!w-40 sm:!px-3" min={today()} value={date} onChange={(e) => goTo(e.target.value)} />
                  <button type="button" aria-label="Later dates" title="Later dates" onClick={() => page(1)} className={ARROW}><ChevronRight size={16} /></button>
                </span>
              )}
            </Heading>
            {!bk && <div className="grid place-items-center gap-2 py-10 text-13 text-ink-400"><Search size={22} /> Pick a patient to see the available tokens</div>}
            {bk && (
              <>
                <div className="mb-2.5 grid grid-cols-7 gap-1">
                  {days.map((d) => {
                    const free = week[d] && freeIn(week[d]);
                    const [dd, mon] = fDate(d).split('-');
                    return (
                      <button key={d} type="button" aria-pressed={d === date} title={fDate(d)} onClick={() => goTo(d)}
                        className={`min-w-0 rounded-lg border py-1 text-center leading-tight ${d === date ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-400'}`}>
                        <span className="block text-10">{week[d]?.day || '…'}</span>
                        <span className="block text-13 font-bold">{dd}<span className="hidden sm:inline"> {mon}</span></span>
                        <span className={`block whitespace-nowrap text-9 font-semibold sm:text-10 ${d === date ? 'text-white/90' : free ? 'text-emerald-700' : 'text-ink-400'}`}>{free === undefined ? '…' : week[d].works ? `${free} free` : 'Closed'}</span>
                      </button>
                    );
                  })}
                </div>
                {!day && <p className="py-6 text-center text-13 text-ink-400">Loading tokens…</p>}
                {day && <TokenGrid day={day} bk={bk} pick={pick} onPick={setPick} />}
              </>
            )}
          </section>
        </div>

        <div className={`mt-3 flex-wrap items-center gap-2 border-t border-ink-100 bg-white pt-3 sm:static sm:flex ${bk ? 'flex' : 'hidden'} ${pick ? 'sticky -bottom-20 z-10 -mx-4 px-4 pb-4 shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.35)] sm:mx-0 sm:px-0 sm:pb-0 sm:shadow-none' : ''}`}>
          <div className="min-w-0 flex-1 basis-full text-13 text-ink-600 sm:basis-0">
            {!pick && (bk ? 'Pick a green token to move the patient, or a blue one to swap with that patient.' : 'Pick the patient whose appointment changes.')}
            {pick && !ready && <div className="font-semibold text-amber-700">The time of this token has passed. Pick a later one.</div>}
            {pick && <Change who={bk.PatientName} from={[bookedNo(bk), bk.ConfirmTime, fTime(bk.ConfirmTime), bk.DoctorName]} to={[pick.No, date, fClock(pick.Time), pick.DoctorName]} />}
            {other && <Change who={other.PatientName} from={[pick.No, date, fClock(pick.Time), pick.DoctorName]} to={[bookedNo(bk), bk.ConfirmTime, fTime(bk.ConfirmTime), bk.DoctorName]} />}
          </div>
          <div className={`flex w-full gap-2 sm:ml-auto sm:w-auto sm:pr-0 ${pick ? 'pr-14' : ''}`}>
            <Button variant="secondary" className={ACTION} icon={CheckCircle2} loading={busy} disabled={!ready} onClick={() => confirm(false)}>{other ? 'Confirm Swap' : 'Confirm'}</Button>
            <Button className={ACTION} icon={Printer} loading={busy} disabled={!ready} onClick={() => confirm(true)}>Confirm &amp; Print</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Heading({ no, title, children }) {
  return (
    <div className="mb-1.5 flex min-h-[2.25rem] items-center gap-2">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full max-[359px]:hidden bg-brand-600 text-12 font-bold text-white">{no}</span>
      <h3 className="mr-auto shrink-0 text-sm font-bold text-ink-900">{title}</h3>
      {children}
    </div>
  );
}

// "suresh: token 3 · 30-Dec-2026 10:00 AM → token 5 · 31-Dec-2026 11:00 AM"
function Change({ who, from, to }) {
  const text = ([no, d, t, dr]) => [no && `Token ${no}`, dr, `${fDate(d)} ${t}`].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <b className="text-ink-900">{who}</b><span className="hidden text-ink-400 sm:inline">{text(from)}</span>
      <ArrowRight size={13} className="shrink-0 text-ink-400" /><b className="text-brand-700">{text(to)}</b>
    </div>
  );
}

function BookingDetails({ bk }) {
  const lines = [
    ['Token', bookedNo(bk)], ['Date', fDate(bk.ConfirmTime)], ['Time', fTime(bk.ConfirmTime)], ['Branch', bk.BranchName],
    ['Type', bk.BookingType], ['Doctor', bk.DoctorName || 'Any doctor'], ['Notes', bk.Notes],
  ].filter(([, v]) => v);
  return (
    <div className="rounded-lg border border-brand-200 bg-white">
      <div className="flex items-center gap-2.5 border-b border-ink-100 px-3 py-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600"><UserRound size={18} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-ink-900">{bk.PatientName}</div>
          <div className="text-12 text-ink-500">{[bk.PatientCode, bk.MobileNo, bk.Age && `${bk.Age} yrs`, bk.Gender].filter(Boolean).join(' · ')}</div>
        </div>
        <span className="hidden sm:block"><Badge color={STATUS_COLOR[bk.Status]}>{bk.Status}</Badge></span>
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5 px-3 py-2">
        {lines.map(([k, v]) => (
          <div key={k} className={`min-w-0 ${k === 'Notes' ? 'col-span-3' : ''}`}>
            <dt className="text-11 text-ink-500">{k}</dt><dd className="truncate text-13 font-semibold text-ink-800" title={String(v)}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// The day's tokens by session. Green = available, blue = another patient's (swap), grey = cannot be picked.
function TokenGrid({ day, bk, pick, onPick }) {
  const tone = useDoctorTone();
  const all = slotsOf(day);
  const sessions = ['Morning', 'Evening', undefined]
    .map((s) => ({ name: s || 'Other', slots: all.filter((x) => (x.Session || undefined) === s) }))
    .filter((s) => s.slots.length)
    .map((s) => ({ ...s, doctors: byDoctor(s.slots) })); // each doctor's own tokens
  if (!sessions.length) return <p className="py-6 text-center text-13 text-ink-500">The clinic is closed on this day. Pick another date.</p>;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-4">{sessions.map((s) => (
    <div key={s.name} className="min-w-0">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-13 font-semibold text-brand-800">{s.name}</span>{s.doctors.length === 1 && <SessionBranch slots={s.slots} tone={tone(s.slots[0].DoctorId)} />}
        <span className="ml-auto whitespace-nowrap text-11 font-semibold text-emerald-700">{s.slots.filter((x) => !x.Booking && !passedOn(day, x)).length} available</span>
      </div>
      {s.doctors.map((list, i) => (
      <div key={i} className={i ? 'mt-2.5' : ''}>
      {s.doctors.length > 1 && <div className="mb-1 flex flex-wrap items-center gap-2"><SessionBranch slots={list} tone={tone(list[0].DoctorId)} /></div>}
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-3">
        {list.map((x) => {
          const b = x.Booking;
          const mine = b?.BookingId === bk.BookingId;
          const closed = b && closedNote(b);
          const passed = !mine && passedOn(day, x);
          // A visit without a token of its own, or whose time has passed, has nothing to give in exchange.
          const off = mine || passed || (b && (closed || b.PatientId === bk.PatientId || !bk.TokenNo || timePassed(bk.ConfirmTime)));
          const sel = pick?.TokenNo === x.TokenNo && pick.VisitType === x.VisitType;
          const tone = sel ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
            : mine ? 'cursor-not-allowed border-amber-300 bg-amber-50 text-amber-800'
              : off ? 'cursor-not-allowed border-ink-200 bg-ink-50 text-ink-400'
                : b ? 'border-sky-300 bg-sky-50 text-sky-800 hover:border-sky-500'
                  : 'border-emerald-300 bg-white text-emerald-700 hover:border-emerald-500 hover:bg-emerald-50';
          return (
            <button key={`${x.VisitType}-${x.TokenNo}`} type="button" disabled={!!off} aria-pressed={sel} onClick={() => onPick(sel ? null : x)}
              title={mine ? 'Current token' : b ? [b.PatientName, closed || (passed ? 'Time passed' : off ? 'cannot be swapped' : 'swap')].join(' · ') : passed ? 'Time passed' : 'Available'}
              className={`min-w-0 rounded-md border px-1.5 py-1 text-left sm:px-2 leading-tight ${tone}`}>
              <span className="flex items-baseline justify-between gap-1"><b className="text-sm tabular-nums">{x.No}</b><span className="whitespace-nowrap text-10">{fClock(x.Time)}</span></span>
              <span className="block truncate text-10 font-semibold">{mine ? 'Current' : b ? b.PatientName : passed ? 'Time passed' : 'Available'}</span>
            </button>
          );
        })}
      </div>
      </div>
      ))}
    </div>
    ))}</div>
  );
}
