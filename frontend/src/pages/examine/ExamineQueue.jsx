import { useEffect, useState } from 'react';
import { Pencil, RefreshCw, Stethoscope } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fTime, today } from '../../lib/fmt';
import { Badge, Button, Field, Input, PageHeader, Select, Table, useToast, PhoneRow } from '../../components/ui';
import ExamineVisit from './ExamineVisit';

// The day's patients whose vital signs are entered, in Token No order: open one to record (or correct) the visit.
export default function ExamineQueue() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [show, setShow] = useState(''); // '' | 'waiting' | 'examined'
  const [text, setText] = useState('');
  const [arrived, setArrived] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(null);

  const load = (d = date, isLive = () => true) => {
    setLoading(true);
    return api.get('/bookings', { params: { from: d, to: d } }).then((r) => {
      if (!isLive()) return;
      setArrived(r.data.filter((b) => b.Status !== 'Cancelled' && (b.CheckInTime || b.Status !== 'Confirmed'))
        .sort((a, b) => (a.VisitTokenNo || 1e9) - (b.VisitTokenNo || 1e9) || a.BookingId - b.BookingId));
    }).catch((e) => { if (isLive()) { setArrived([]); toast(errMsg(e), 'error'); } }).finally(() => { if (isLive()) setLoading(false); });
  };
  useEffect(() => { let live = true; load(date, () => live); return () => { live = false; }; }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  if (sel) return <ExamineVisit booking={sel} onBack={() => { setSel(null); load(); }} onSaved={() => { setSel(null); load(); }} />;

  // A visit examined without vital signs stays, so its assessment can still be corrected.
  const all = arrived.filter((r) => r.HasVitals || r.Status !== 'Confirmed');
  const noVitals = arrived.length - all.length;
  const waiting = all.filter((r) => r.Status === 'Confirmed').length;
  const term = text.trim().toLowerCase();
  const rows = all.filter((r) => (!show || (show === 'waiting') === (r.Status === 'Confirmed'))
    && (!term || [r.PatientName, r.PatientCode, r.MobileNo].some((v) => String(v || '').toLowerCase().includes(term))));
  const canOpen = (r) => r.Status === 'Confirmed' || r.Status === 'Examined'; // a billed visit can no longer be changed
  const actions = (r) => canOpen(r) && (r.Status === 'Confirmed'
            ? <Button size="sm" icon={Stethoscope} onClick={(e) => { e.stopPropagation(); setSel(r); }}>{r.HasDraft ? 'Continue' : 'Examine'}</Button>
            : <Button size="sm" variant="secondary" icon={Pencil} onClick={(e) => { e.stopPropagation(); setSel(r); }}>Edit</Button>);
  const status = (r) => (r.Status === 'Confirmed' && r.HasDraft ? <Badge color="blue">Draft</Badge> : <Badge color={r.Status === 'Confirmed' ? 'amber' : 'green'}>{r.Status === 'Confirmed' ? 'Waiting' : r.Status}</Badge>);
  return (
    <div className="fit">
      <PageHeader title="Examine" subtitle={`${waiting} waiting · ${all.length - waiting} examined${noVitals ? ` · ${noVitals} vital signs pending` : ''}`}
        actions={<Button variant="secondary" icon={RefreshCw} onClick={() => load()}>Refresh</Button>} />
      <Table keyField="BookingId" rows={rows} loading={loading}
        empty={all.length ? 'No matching patient' : noVitals ? `Vital signs are not entered yet for ${noVitals} arrived ${noVitals === 1 ? 'patient' : 'patients'}. Patients show here after that.` : `No patients have arrived on ${fDate(date)}. Confirm them in Patient Check-in first.`}
        onRowClick={(r) => canOpen(r) && setSel(r)}
        top={(
          <div className="filter-form grid items-end gap-3 sm:grid-cols-[170px_170px_1fr]">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></Field>
            <Field label="Show"><Select value={show} onChange={(e) => setShow(e.target.value)}><option value="">All</option><option value="waiting">Waiting</option><option value="examined">Examined</option></Select></Field>
            <Field label="Search"><Input placeholder="Name, mobile or Patient ID" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          </div>
        )}
        phone={(r) => (
          <PhoneRow token={r.VisitTokenNo} title={r.PatientName} badge={status(r)} actions={actions(r)}
            lines={[[r.PatientCode, r.Age, r.Gender], [r.MobileNo, r.BookingType], [`Arrived ${fTime(r.CheckInTime || r.ConfirmTime)}`, r.DoctorName]]} />
        )}
        columns={[
          { label: 'Token No', render: (r) => (r.VisitTokenNo ? <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{r.VisitTokenNo}</span> : <span className="text-ink-300">—</span>) },
          { label: 'Patient Name', render: (r) => <div><div className="font-medium">{r.PatientName}</div><div className="font-mono text-xs text-ink-400">{r.PatientCode}</div></div> },
          { label: 'Age / Gender', render: (r) => [r.Age, r.Gender].filter((v) => v !== null && v !== '').join(' / ') || <span className="text-ink-300">—</span> },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: 'Type', key: 'BookingType' },
          { label: 'Arrived', render: (r) => fTime(r.CheckInTime || r.ConfirmTime) },
          { label: 'Doctor', key: 'DoctorName' },
          { label: 'Status', render: status },
          { label: '', className: 'text-right whitespace-nowrap', render: actions },
        ]} />
    </div>
  );
}
