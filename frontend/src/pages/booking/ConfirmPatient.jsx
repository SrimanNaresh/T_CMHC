import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, HeartPulse, Search, UserPlus, X, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fTime, isoDate, today } from '../../lib/fmt';
import { useAuth } from '../../lib/auth';
import { canSee } from '../../lib/menu';
import ConfirmForm, { waResult } from '../../components/ConfirmForm';
import { WhatsAppIcon } from '../../lib/whatsapp';
import VitalsModal from '../../components/VitalsModal';
import { bookedNo } from '../../lib/sessions';
import { Badge, Button, Card, Field, Input, PageHeader, Table, useToast } from '../../components/ui';

// Badge colour of each visit type.
const TYPE_COLOR = { Booking: 'blue', 'Walk-in': 'amber', 'Follow-up': 'teal' };
const TYPE_TAG = { Booking: 'bg-brand-50 text-brand-700', 'Walk-in': 'bg-amber-50 text-amber-700', 'Follow-up': 'bg-teal-50 text-teal-700' };

// Confirmed patients in Token No order, then the ones still to come (they stay in appointment time order).
const byToken = (list) => [...list].sort((a, b) => (a.VisitTokenNo || 1e9) - (b.VisitTokenNo || 1e9));

export default function ConfirmPatient() {
  const nav = useNavigate();
  const toast = useToast();
  const { screens } = useAuth();
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(today());
  const [q, setQ] = useState({ name: '', mobile: '' });
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [openRow, setOpenRow] = useState(null); // phones: PatientId of the row showing its details
  const [vitalsFor, setVitalsFor] = useState(null); // BookingId
  const [sendWa, setSendWa] = useState(true); // WhatsApp the default template on Confirm

  useEffect(() => {
    const id = params.get('patientId');
    if (id) api.get(`/patients/${id}`).then((r) => setSel(r.data));
  }, [params]);

  // The day's appointments; with a name / mobile, every matching patient (with their next appointment from that day).
  const load = async (query = q) => {
    setLoading(true);
    try { setRows(byToken((await api.get('/checkin', { params: { date, ...query } })).data)); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = (e) => { e?.preventDefault(); setSel(null); load(); };
  const clearSearch = () => { const blank = { name: '', mobile: '' }; setQ(blank); setSel(null); setParams({}); load(blank); }; // back to the day's list
  const reset = () => { setSel(null); setParams({}); load(); };

  const confirm = async (r) => {
    setBusyId(r.BookingId);
    try {
      const res = await api.put(`/bookings/${r.BookingId}/checkin`, { SendWhatsApp: sendWa });
      toast(`${r.Name} confirmed · Token No ${res.data.VisitTokenNo}`);
      waResult(toast, res.data.whatsapp);
      load();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusyId(null); }
  };

  const cancel = async (r) => {
    if (!window.confirm(`Cancel the visit of ${r.Name}${r.VisitTokenNo ? ` (Token No ${r.VisitTokenNo})` : ''}?`)) return;
    try { await api.put(`/bookings/${r.BookingId}/cancel`); toast(`${r.Name}: visit cancelled`); } catch (e) { toast(errMsg(e), 'error'); }
    load();
  };

  const searching = !!(q.name || q.mobile);
  const isToday = date === today();
  const apptOn = (r) => r.BookingId && isoDate(r.ApptTime) === date;
  const arrived = rows?.filter((r) => r.CheckInTime && apptOn(r)).length ?? 0;
  const appts = rows?.filter(apptOn).length ?? 0;
  const typeCounts = Object.keys(TYPE_COLOR).map((t) => [t, rows?.filter((r) => apptOn(r) && r.BookingType === t).length ?? 0]).filter(([, n]) => n);
  const newCount = rows?.filter((r) => apptOn(r) && r.IsNewPatient).length ?? 0;

  // A visit can be cancelled until its vital signs are entered (the server checks this too).
  const canCancel = (r) => apptOn(r) && date >= today() && r.BookingStatus === 'Confirmed' && !r.VitalId;

  // What the last column offers for a row.
  const action = (r) => {
    if (r.CheckInTime) {
      return canSee(screens, 'vitals') && <Button size="sm" variant="secondary" icon={HeartPulse} onClick={(e) => { e.stopPropagation(); setVitalsFor(r.BookingId); }}>Vitals</Button>;
    }
    if (apptOn(r) && isoDate(r.ApptTime) === today() && r.BookingStatus === 'Confirmed') {
      return (
        <Button size="sm" icon={CheckCircle2} loading={busyId === r.BookingId} onClick={(e) => { e.stopPropagation(); confirm(r); }}>Confirm</Button>
      );
    }
    if (r.BookingId && r.BookingStatus !== 'Confirmed') return <Badge color="slate">{r.BookingStatus}</Badge>;
    if (r.BookingId) return <span className="text-xs text-ink-400">Upcoming</span>;
    return <span className="text-xs font-medium text-brand-700">Walk-in →</span>;
  };

  // Phones: Token No, name, mobile and icon buttons on one row; everything else opens below it.
  const phoneRow = (r) => {
    const open = openRow === r.PatientId;
    const canConfirm = !r.CheckInTime && apptOn(r) && isoDate(r.ApptTime) === today() && r.BookingStatus === 'Confirmed';
    const status = r.CheckInTime ? <Badge color="green">{fTime(r.CheckInTime)}</Badge> : r.BookingId && r.BookingStatus !== 'Confirmed' ? r.BookingStatus : r.BookingId ? 'Not yet' : null;
    const details = [
      ['Patient ID', <span className="font-mono text-brand-700">{r.PatientCode}</span>],
      ['Appointment', r.BookingId && fDate(r.ApptTime)],
      ['Time', r.BookingId && fTime(r.ApptTime)],
      ['B-Token', bookedNo(r)],
      ['Confirmed', status],
      ['Vital Signs', r.CheckInTime && (r.VitalId ? 'Taken' : 'Pending')],
      ['Age', r.Age],
    ];
    const icon = '!p-2'; // easy to tap
    const tag = 'whitespace-nowrap rounded px-1.5 py-0.5 text-11 font-semibold leading-none';
    return (
      <div className={open ? 'bg-brand-50/40' : ''}>
        <div className="flex items-center gap-2.5 py-2 pl-3 pr-1.5">
          <button type="button" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} details of ${r.Name}`} onClick={() => setOpenRow(open ? null : r.PatientId)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-13 font-semibold ${r.VisitTokenNo ? 'bg-brand-100 text-brand-700' : 'bg-ink-100 text-ink-400'}`}>{r.VisitTokenNo || '—'}</span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold leading-tight text-ink-900">{r.Name}</span>
              <span className="mt-0.5 block text-13 leading-tight text-ink-500">{r.MobileNo || 'No mobile'}</span>
              {(r.BookingId || !!r.IsNewPatient) && (
                <span className="mt-1 flex flex-wrap items-center gap-1">
                  {r.BookingId && <span className={`${tag} ${TYPE_TAG[r.BookingType] || 'bg-ink-100 text-ink-600'}`}>{r.BookingType}</span>}
                  {!!r.IsNewPatient && <span className={`${tag} bg-violet-50 text-violet-700`}>New Patient</span>}
                </span>
              )}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            {canConfirm && <Button size="sm" className={icon} icon={CheckCircle2} loading={busyId === r.BookingId} aria-label={`Confirm ${r.Name}`} title="Confirm" onClick={() => confirm(r)} />}
            {r.CheckInTime && canSee(screens, 'vitals') && <Button size="sm" className={icon} variant="secondary" icon={HeartPulse} aria-label={`Vital signs of ${r.Name}`} title="Vitals" onClick={() => setVitalsFor(r.BookingId)} />}
            {!apptOn(r) && <Button size="sm" className={icon} icon={ArrowRight} aria-label={`Check in ${r.Name} as a walk-in`} title="Walk-in" onClick={() => setSel(r)} />}
            {rows.some(canCancel) && <Button size="sm" className={`${icon} ${canCancel(r) ? '!text-red-600' : 'invisible'}`} variant="ghost" icon={XCircle} aria-label={`Cancel the visit of ${r.Name}`} title="Cancel" onClick={() => cancel(r)} />}
            <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => setOpenRow(open ? null : r.PatientId)} className="p-1.5 text-ink-400"><ChevronDown size={18} className={`transition-transform ${open ? 'rotate-180' : ''}`} /></button>
          </div>
        </div>
        {open && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 pb-3 pt-0.5">
            {details.map(([label, v]) => (
              <div key={label} className="min-w-0">
                <dt className="text-11 text-ink-500">{label}</dt>
                <dd className="text-13 font-medium text-ink-800">{v || <span className="text-ink-300">—</span>}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  };

  return (
    // form-compact: smaller text throughout this screen, same as the Patient Assessment form.
    <div className="form-compact fit w-full">
      <PageHeader title="Patient Check-in" subtitle={<>
        <span className="sm:hidden">Confirm patients as they arrive</span>
        <span className="max-sm:hidden">Today's appointments by default: Confirm when the patient arrives, or search to check in a walk-in</span>
      </>} />
      <Card className="mb-3 !pb-4 !pt-3 max-sm:!pb-3 max-sm:!pt-2.5">
        {/* Phones: name and mobile on the first row, date and buttons on the second, all the same height. */}
        <form onSubmit={search} className="grid grid-cols-2 items-end gap-3 max-sm:gap-y-2 max-sm:[&_input]:!h-[2.1rem] max-sm:[&_input]:!py-0 max-sm:[&_button]:!h-[2.1rem] max-sm:[&_button]:!py-0 sm:grid-cols-[170px_1fr_1fr_auto_auto]">
          <Field label="Appointment Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></Field>
          <Field label="Patient Name" className="max-sm:order-first"><Input value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} /></Field>
          <Field label="Mobile No" className="max-sm:order-first"><Input inputMode="numeric" value={q.mobile} onChange={(e) => setQ({ ...q, mobile: e.target.value.replace(/\D/g, '') })} /></Field>
          <div className="flex gap-2 sm:contents">
            <Button type="submit" icon={Search} loading={loading} className="max-sm:min-w-0 max-sm:flex-1 max-sm:!px-2 max-[359px]:[&>svg]:hidden">Search</Button>
            {searching
              ? <Button type="button" variant="secondary" icon={X} onClick={clearSearch} aria-label="Clear" title="Clear" className="max-sm:w-[2.1rem] max-sm:shrink-0 max-sm:!px-0"><span className="max-sm:hidden">Clear</span></Button>
              : <Button type="button" variant="secondary" icon={RefreshCw} onClick={() => load()} aria-label="Refresh" title="Refresh" className="max-sm:w-[2.1rem] max-sm:shrink-0 max-sm:!px-0"><span className="max-sm:hidden">Refresh</span></Button>}
          </div>
        </form>
      </Card>

      {sel ? (
        <Card title="Confirm Visit" actions={<Button size="sm" variant="ghost" icon={X} onClick={reset}>Change patient</Button>}>
          {/* Patient details in one compact line (label: value), wrapping only on narrow screens. */}
          <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-brand-50 px-4 py-1.5 text-sm leading-tight">
            <span><span className="text-xs text-ink-500">Patient ID: </span><span className="font-mono font-semibold text-brand-800">{sel.PatientCode}</span></span>
            <span><span className="text-xs text-ink-500">Name: </span><span className="font-medium">{sel.Name}</span></span>
            <span><span className="text-xs text-ink-500">Mobile No: </span>{sel.MobileNo || '—'}</span>
            <span><span className="text-xs text-ink-500">Age: </span>{sel.Age ?? '—'}</span>
          </div>
          <ConfirmForm patient={sel} onDone={() => (canSee(screens, 'confirmList') ? nav('/booking/list') : reset())} />
        </Card>
      ) : rows && (
        <>
          {/* Phones: one summary card. */}
          <div className="mb-2 overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-card md:hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0 leading-tight">
                <div className="text-sm font-semibold text-ink-900">{searching ? 'Search results' : isToday ? 'Today' : fDate(date)}</div>
                <div className="text-11 text-ink-500">{searching ? `${rows.length} found` : `${isToday ? `${fDate(date)} · ` : ''}${appts} ${appts === 1 ? 'patient' : 'patients'}`}</div>
              </div>
              <label className="flex shrink-0 items-center gap-1.5 rounded-lg bg-ink-50 px-2 py-1.5 text-xs font-medium text-ink-700">
                <span className="text-[#1DA851]"><WhatsAppIcon size={14} /></span> Send on Confirm
                <input type="checkbox" checked={sendWa} onChange={(e) => setSendWa(e.target.checked)} />
              </label>
            </div>
            {!searching && appts > 0 && (
              <dl className="grid auto-cols-fr grid-flow-col divide-x divide-ink-100 border-t border-ink-100 text-center">
                {[
                  ...Object.keys(TYPE_COLOR).map((t) => [t, typeCounts.find(([k]) => k === t)?.[1] ?? 0]).filter(([t, n]) => n || t !== 'Follow-up'),
                  ['New', newCount],
                  ...(isToday ? [['Confirmed', `${arrived}/${appts}`]] : []),
                ].map(([label, n]) => (
                  <div key={label} className="flex min-w-0 flex-col-reverse py-1.5">
                    <dt className="text-11 leading-tight text-ink-500">{label}</dt>
                    <dd className={`text-base font-bold leading-tight ${label === 'Confirmed' ? 'text-emerald-700' : 'text-ink-900'}`}>{n}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm max-md:hidden">
            <span className="section-title">{searching ? 'Search results' : `Appointments on ${fDate(date)}`}</span>
            {!searching && <>
              <Badge>{appts} {appts === 1 ? 'patient' : 'patients'}</Badge>
              {typeCounts.map(([t, n]) => <Badge key={t} color={TYPE_COLOR[t]}>{n} {t}</Badge>)}
              {newCount > 0 && <Badge color="violet">{newCount} New Patient</Badge>}
              {isToday && <Badge color="green">{arrived} confirmed</Badge>}
            </>}
            <label className="ml-auto flex items-center gap-1.5 text-13 text-ink-600" title="Sends the default template from Clinic Master">
              <input type="checkbox" checked={sendWa} onChange={(e) => setSendWa(e.target.checked)} />
              <span className="text-[#1DA851]"><WhatsAppIcon size={14} /></span> WhatsApp the patient on Confirm
            </label>
          </div>
          <Table keyField="PatientId" rows={rows} loading={loading} phone={phoneRow}
            onRowClick={(r) => { if (!apptOn(r)) setSel(r); }}
            empty={searching ? 'No matching patient in the Patient List' : `No appointments on ${fDate(date)}. Search by name or mobile to check in a walk-in.`}
            columns={[
              { label: 'Patient ID', render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
              { label: 'Name', render: (r) => (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {r.Name}
                  {!!r.IsNewPatient && <span title="First visit to the clinic"><Badge color="violet">New Patient</Badge></span>}
                </span>
              ) },
              { label: 'Type', render: (r) => (r.BookingId ? <Badge color={TYPE_COLOR[r.BookingType]}>{r.BookingType}</Badge> : <span className="text-ink-300">—</span>) },
              { label: 'Mobile No', key: 'MobileNo' },
              { label: 'Age', key: 'Age' },
              { label: 'Appointment Date', render: (r) => (r.BookingId ? <span className="font-medium">{fDate(r.ApptTime)}</span> : <span className="text-ink-300">—</span>) },
              { label: 'Time', render: (r) => (r.BookingId ? <span className="whitespace-nowrap">{fTime(r.ApptTime)}</span> : <span className="text-ink-300">—</span>) },
              { label: 'B-Token', render: (r) => (r.TokenNo ? <span className="font-medium" title="Token booked in advance">{bookedNo(r)}</span> : <span className="text-ink-300">—</span>) },
              { label: 'Token No', render: (r) => (r.VisitTokenNo
                ? <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{r.VisitTokenNo}</span>
                : <span className="text-ink-300" title={r.BookingId && !r.CheckInTime ? 'Given when the patient is confirmed' : undefined}>—</span>) },
              { label: 'Confirmed', render: (r) => (r.CheckInTime ? <Badge color="green">{fTime(r.CheckInTime)}</Badge> : <span className="text-ink-300">—</span>) },
              { label: '', className: 'text-right whitespace-nowrap', render: (r) => (
                <span className="inline-flex items-center gap-2">
                  {action(r)}
                  {/* Kept as an empty space on the other rows, so the buttons before it stay in line. */}
                  {rows.some(canCancel) && <Button size="sm" variant="ghost" icon={XCircle} className={canCancel(r) ? 'hover:!bg-red-50 hover:!text-red-600' : 'invisible'} onClick={(e) => { e.stopPropagation(); cancel(r); }}>Cancel</Button>}
                </span>) },
            ]} />
          {canSee(screens, 'patientRegistration') && searching && (
            <div className="mt-3 flex items-center gap-3 text-sm text-ink-500">
              Not in the list?
              {/* No match → primary call to action; otherwise a quieter secondary button. */}
              <Button icon={UserPlus} variant={rows.length === 0 ? 'primary' : 'secondary'}
                onClick={() => nav(`/registration/patient?name=${encodeURIComponent(q.name)}&mobile=${encodeURIComponent(q.mobile)}`)}>
                Register new patient
              </Button>
            </div>
          )}
        </>
      )}
      <VitalsModal bookingId={vitalsFor} onClose={() => setVitalsFor(null)} onSaved={() => load()} />
    </div>
  );
}
