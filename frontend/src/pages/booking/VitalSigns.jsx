import { useEffect, useState } from 'react';
import { HeartPulse, Pencil, RefreshCw } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fTime, today } from '../../lib/fmt';
import { vitalSummary } from '../../lib/vitals';
import VitalsModal from '../../components/VitalsModal';
import { Badge, Button, Field, Input, PageHeader, Select, Table, useToast, PhoneRow } from '../../components/ui';

// The day's arrived patients: take or correct the vital signs of each visit.
export default function VitalSigns() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [text, setText] = useState('');
  const [show, setShow] = useState(''); // '' | 'pending' | 'taken'
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);

  const load = (d = date, isLive = () => true) => {
    setLoading(true);
    return api.get('/vitals', { params: { date: d } }).then((r) => { if (isLive()) setAll(r.data); })
      .catch((e) => { if (isLive()) { setAll([]); toast(errMsg(e), 'error'); } }).finally(() => { if (isLive()) setLoading(false); });
  };
  useEffect(() => { let live = true; load(date, () => live); return () => { live = false; }; }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const term = text.trim().toLowerCase();
  const rows = all.filter((r) => (!show || (show === 'taken') === !!r.VitalId)
    && (!term || [r.PatientName, r.PatientCode, r.MobileNo].some((v) => String(v || '').toLowerCase().includes(term))));
  const taken = all.filter((r) => r.VitalId).length;

  const actions = (r) => (r.VitalId
            ? <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setOpenId(r.BookingId)}>Edit</Button>
            : <Button size="sm" icon={HeartPulse} onClick={() => setOpenId(r.BookingId)}>Take vitals</Button>);
  return (
    <div className="fit">
      <PageHeader title="Vital Signs" subtitle={`${all.length} arrived · ${taken} taken · ${all.length - taken} pending`}
        actions={<Button variant="secondary" icon={RefreshCw} onClick={() => load()}>Refresh</Button>} />
      <Table keyField="BookingId" rows={rows} loading={loading}
        empty={all.length ? 'No matching patient' : `No patients have arrived on ${fDate(date)}. Confirm them in Patient Check-in first.`}
        top={(
          <div className="filter-form grid items-end gap-3 sm:grid-cols-[170px_170px_1fr]">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></Field>
            <Field label="Show"><Select value={show} onChange={(e) => setShow(e.target.value)}><option value="">All</option><option value="pending">Pending</option><option value="taken">Taken</option></Select></Field>
            <Field label="Search"><Input placeholder="Name, mobile or Patient ID" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          </div>
        )}
        phone={(r) => (
          <PhoneRow token={r.VisitTokenNo} title={r.PatientName} badge={r.VitalId ? <Badge color="green">Taken</Badge> : <Badge color="amber">Pending</Badge>} actions={actions(r)}
            lines={[[r.PatientCode, r.Age, r.Gender], [`Arrived ${fTime(r.CheckInTime || r.ConfirmTime)}`], [r.VitalId && (vitalSummary(r) || 'Comments only')]]} />
        )}
        columns={[
          { label: 'Token No', sort: (r) => r.VisitTokenNo, render: (r) => (r.VisitTokenNo ? <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{r.VisitTokenNo}</span> : <span className="text-ink-300">—</span>) },
          { label: 'Patient Name', sort: (r) => r.PatientName, render: (r) => <div><div className="font-medium">{r.PatientName}</div><div className="font-mono text-xs text-ink-400">{r.PatientCode}</div></div> },
          { label: 'Age / Gender', render: (r) => [r.Age, r.Gender].filter((v) => v !== null && v !== '').join(' / ') || <span className="text-ink-300">—</span> },
          { label: 'Arrived', sort: (r) => r.CheckInTime || r.ConfirmTime, render: (r) => fTime(r.CheckInTime || r.ConfirmTime) },
          { label: 'Vital Signs', render: (r) => (r.VitalId ? <span className="block min-w-[15rem] text-13">{vitalSummary(r) || 'Comments only'}</span> : <Badge color="amber">Pending</Badge>) },
          { label: '', className: 'text-right whitespace-nowrap', render: actions },
        ]} />
      <VitalsModal bookingId={openId} onClose={() => setOpenId(null)} onSaved={(row) => setAll((l) => l.map((x) => (x.BookingId === row.BookingId ? row : x)))} />
    </div>
  );
}
