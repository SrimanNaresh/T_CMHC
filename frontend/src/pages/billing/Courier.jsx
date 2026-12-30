import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PackageCheck, Pencil, Plus, Printer, Save, Send, Trash2 } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fDate, isoDate, money, today } from '../../lib/fmt';
import { printSheet } from '../../lib/print';
import ClinicListSelect from '../../components/ClinicListSelect';
import { Badge, Button, Field, Input, Modal, Select, Table, Textarea, useToast } from '../../components/ui';
import BillingHeader from './BillingHeader';

const STATUS_TONE = { 'To send': 'amber', Sent: 'blue', Delivered: 'green', Returned: 'red' };
const MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
const blank = { PatientId: null, ReceiverName: '', MobileNo: '', Address: '', Items: '', CourierName: '', TrackingNo: '', Charge: '', PaymentMode: '', Status: 'To send', SentDate: '', DeliveredDate: '', Notes: '' };
const formOf = (r) => ({ ...Object.fromEntries(Object.keys(blank).map((k) => [k, r[k] ?? blank[k]])), Charge: Number(r.Charge) ? String(r.Charge) : '', SentDate: isoDate(r.SentDate), DeliveredDate: isoDate(r.DeliveredDate) });
// The dates a status needs are filled with today; they can be changed.
const withStatus = (f, Status) => ({ ...f, Status, SentDate: Status === 'To send' ? '' : f.SentDate || today(), DeliveredDate: Status === 'Delivered' ? f.DeliveredDate || today() : '' });

// Address label to stick on the parcel. The contents are not printed on it, as anyone can read a label.
function Label({ parcel: r, clinic }) {
  return (
    <div className="mx-auto max-w-lg border-2 border-ink-900 bg-white text-ink-900">
      <div className="p-4">
        <div className="text-sm font-bold uppercase tracking-wide">To</div>
        <div className="mt-1 text-2xl font-bold leading-tight">{r.ReceiverName}</div>
        <div className="mt-1 whitespace-pre-wrap break-words text-lg leading-snug">{r.Address}</div>
        <div className="mt-2 text-lg font-bold">Mobile: {r.MobileNo}</div>
      </div>
      <div className="border-t-2 border-ink-900 p-4">
        <div className="text-xs font-bold uppercase tracking-wide">From</div>
        <div className="flex items-center gap-3">
          {clinic.Logo && <img src={clinic.Logo} alt="" className="h-12 w-12 shrink-0 object-contain" />}
          <div className="min-w-0">
            <div className="text-base font-bold">{clinic.ClinicName}</div>
            <div className="whitespace-pre-wrap text-sm leading-snug">{clinic.Address}</div>
            {clinic.ContactNo && <div className="text-sm">Phone: {clinic.ContactNo}</div>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t-2 border-ink-900 px-4 py-2 text-sm">
        <span>Parcel No: <b>{r.CourierNo}</b></span>
        {r.CourierName && <span>Courier: <b>{r.CourierName}</b></span>}
        {r.TrackingNo && <span>Tracking No: <b>{r.TrackingNo}</b></span>}
        {r.SentDate && <span>Date: <b>{fDate(r.SentDate)}</b></span>}
      </div>
    </div>
  );
}

// Finds the patient the parcel is for by name, mobile or Patient ID.
function PatientPicker({ onPick }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  useEffect(() => {
    const q = text.trim();
    setFound(null);
    if (q.length < 2) return undefined;
    let live = true;
    const t = setTimeout(() => api.get('/patients', { params: { search: q } }).then((r) => live && setFound(r.data.slice(0, 20))).catch((e) => live && toast(errMsg(e), 'error')), 250);
    return () => { live = false; clearTimeout(t); };
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="min-h-[14rem]">
      <Field label="Patient" required><Input autoFocus placeholder="Type name, mobile or Patient ID" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      {found?.length === 0 && <p className="py-6 text-center text-13 text-ink-500">No matching patient</p>}
      {found?.length > 0 && (
        <ul className="mt-2 max-h-56 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-200">
          {found.map((p) => (
            <li key={p.PatientId}>
              <button type="button" onClick={() => onPick(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-brand-50">
                <span className="min-w-0 truncate text-sm font-medium text-ink-900">{p.Name}</span>
                <span className="shrink-0 text-12 text-ink-500">{[p.PatientCode, p.MobileNo].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const patientForm = (p) => ({ ...blank, PatientId: p.PatientId, ReceiverName: p.Name || '', MobileNo: p.MobileNo || '', Address: p.Address || '' });

// row: { form, id?, no?, patient? } — id set = an existing parcel.
function CourierForm({ row, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(row.form);
  const [who, setWho] = useState(row.patient);
  const [busy, setBusy] = useState(false);
  const start = useRef(JSON.stringify(row.form));
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const close = () => { if (JSON.stringify(f) === start.current || window.confirm('Close without saving this parcel?')) onClose(); };
  const pick = (p) => { const form = patientForm(p); start.current = JSON.stringify(form); setF(form); setWho(`${p.Name} · ${p.PatientCode}`); };

  const save = async (e) => {
    e.preventDefault();
    const andPrint = e.nativeEvent.submitter?.value === 'print';
    if (f.Status !== 'To send' && !f.CourierName) { toast('Select the courier company', 'error'); return; }
    setBusy(true);
    try {
      const { data } = row.id ? await api.put(`/couriers/${row.id}`, f) : await api.post('/couriers', f);
      toast(`Parcel ${data.CourierNo} saved`);
      onSaved(andPrint ? data : null);
    } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open width="max-w-4xl" onClose={close} title={row.id ? `Parcel ${row.no}` : 'New parcel'}
      footer={f.PatientId && (
        <>
          <span className="mr-auto min-w-0 truncate text-12 text-ink-500">{who}</span>
          <Button variant="secondary" className="max-sm:hidden" onClick={close}>Cancel</Button>
          <Button type="submit" form="courier-form" variant="secondary" icon={Save} disabled={busy}>Save</Button>
          <Button type="submit" form="courier-form" value="print" icon={Printer} loading={busy} title="Save and print the address label">Save &amp; print</Button>
        </>
      )}>
      {!f.PatientId ? <PatientPicker onPick={pick} /> : (
        <form id="courier-form" onSubmit={save} className="grid grid-cols-2 gap-x-4 gap-y-2.5 md:grid-cols-4">
          <Field label="Receiver name" required className="col-span-2"><Input required maxLength={150} value={f.ReceiverName} onChange={set('ReceiverName')} /></Field>
          <Field label="Mobile No" required className="col-span-2 md:col-span-1"><Input required inputMode="numeric" pattern="\d{10}" title="10 digits" maxLength={10} value={f.MobileNo} onChange={(e) => setF((s) => ({ ...s, MobileNo: e.target.value.replace(/\D/g, '') }))} /></Field>
          <Field label="Status" className="col-span-2 md:col-span-1"><Select value={f.Status} onChange={(e) => setF((s) => withStatus(s, e.target.value))}>{Object.keys(STATUS_TONE).map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <Field label="Address with PIN code" required className="col-span-2"><Textarea required rows={2} maxLength={500} className="block" value={f.Address} onChange={set('Address')} /></Field>
          <Field label="Parcel contents" required className="col-span-2"><Textarea required rows={2} maxLength={500} className="block" placeholder="Medicines for 30 days" value={f.Items} onChange={set('Items')} /></Field>
          <div className="col-span-2">
            <span className="label">Courier company{f.Status !== 'To send' && <span className="text-red-500"> *</span>}</span>
            <ClinicListSelect floating field="courier" name="Courier company" value={f.CourierName} onChange={(v) => setF((s) => ({ ...s, CourierName: v }))} />
          </div>
          <Field label="Tracking No" className="col-span-2"><Input maxLength={60} value={f.TrackingNo} onChange={set('TrackingNo')} /></Field>
          <Field label="Courier charge (₹)"><Input type="number" min="0" max="1000000" step="0.01" placeholder="0" value={f.Charge} onChange={set('Charge')} /></Field>
          <Field label="Payment"><Select value={f.PaymentMode} onChange={set('PaymentMode')}><option value="">Not paid</option>{MODES.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          {f.Status !== 'To send' && <Field label="Sent date" required><Input required type="date" value={f.SentDate} onChange={set('SentDate')} /></Field>}
          {f.Status === 'Delivered' && <Field label="Delivered date" required><Input required type="date" min={f.SentDate} value={f.DeliveredDate} onChange={set('DeliveredDate')} /></Field>}
          <Field label="Notes" className={`col-span-2 ${f.Status === 'Delivered' ? 'md:col-span-4' : f.Status === 'To send' ? '' : 'md:col-span-1'}`}><Input maxLength={500} value={f.Notes} onChange={set('Notes')} /></Field>
        </form>
      )}
    </Modal>
  );
}

export default function Courier() {
  const toast = useToast();
  const nav = useNavigate();
  const { state } = useLocation();
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState(null);
  const { clinic } = useAuth();
  const [fullClinic, setFullClinic] = useState(clinic || {});
  const [label, setLabel] = useState(null); // { parcel }: the label being printed
  const [busy, setBusy] = useState(null); // CourierId being marked delivered

  const load = (isLive = () => true) => api.get('/couriers', { params: { status, search: search.trim() } })
    .then((r) => isLive() && setRows(r.data)).catch((e) => { if (isLive()) { setRows([]); toast(errMsg(e), 'error'); } }).finally(() => isLive() && setLoading(false));
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => load(() => live), search ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [status, search]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { api.get('/clinic').then((r) => r.data && setFullClinic(r.data)).catch(() => {}); }, []);
  useEffect(() => { if (label) printSheet(); }, [label]);

  // Opened from a bill: start a parcel for that patient.
  useEffect(() => {
    if (!state?.patientId) return;
    nav('.', { replace: true, state: null });
    api.get(`/patients/${state.patientId}`).then(({ data: p }) => setEdit({ form: patientForm(p), patient: `${p.Name} · ${p.PatientCode}` })).catch((e) => toast(errMsg(e), 'error'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (r, next) => setEdit({ id: r.CourierId, no: r.CourierNo, patient: `${r.PatientName} · ${r.PatientCode}`, form: next ? withStatus(formOf(r), next) : formOf(r) });
  const delivered = async (r) => {
    setBusy(r.CourierId);
    try { await api.put(`/couriers/${r.CourierId}`, withStatus(formOf(r), 'Delivered')); toast(`Parcel ${r.CourierNo} delivered`); await load(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(null); }
  };
  const remove = async (r) => {
    if (!window.confirm(`Delete parcel ${r.CourierNo} of ${r.PatientName}?`)) return;
    try { await api.delete(`/couriers/${r.CourierId}`); toast('Parcel deleted'); load(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const actions = (r) => (
    <span className="inline-flex items-center justify-end gap-1">
      {r.Status === 'To send' && <Button size="sm" icon={Send} onClick={() => open(r, 'Sent')}>Send</Button>}
      {r.Status === 'Sent' && <Button size="sm" variant="secondary" icon={PackageCheck} loading={busy === r.CourierId} onClick={() => delivered(r)}>Delivered</Button>}
      <Button size="sm" variant="ghost" icon={Printer} title="Print address label" aria-label={`Print the label of ${r.CourierNo}`} onClick={() => setLabel({ parcel: r })} />
      <Button size="sm" variant="ghost" icon={Pencil} title="Edit" aria-label={`Edit ${r.CourierNo}`} onClick={() => open(r)} />
      <Button size="sm" variant="ghost" icon={Trash2} title="Delete" aria-label={`Delete ${r.CourierNo}`} onClick={() => remove(r)} />
    </span>
  );
  const dash = <span className="text-ink-300">—</span>;
  const charge = (r) => (Number(r.Charge) ? <>{money(r.Charge)} <span className={`block text-11 ${r.PaymentMode ? 'text-ink-500' : 'font-semibold text-amber-700'}`}>{r.PaymentMode || 'Not paid'}</span></> : dash);

  return (
    <>
    <div className="fit no-print">
      <BillingHeader title="Courier" subtitle="Medicines sent to patients" />
      <Table keyField="CourierId" rows={rows} loading={loading} empty={search.trim() || status !== 'open' ? 'No matching parcel' : 'No parcels to send or on the way. Click New parcel to add one.'}
        top={(
          <div className="filter-form grid items-end gap-3 sm:grid-cols-[200px_1fr_auto]">
            <Field label="Show"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">To send and sent</option>{Object.keys(STATUS_TONE).map((s) => <option key={s}>{s}</option>)}<option value="">All</option></Select></Field>
            <Field label="Search"><Input placeholder="Name, mobile, tracking or parcel no" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
            <Button icon={Plus} onClick={() => setEdit({ form: blank })}>New parcel</Button>
          </div>
        )}
        phone={(r) => (
          <div className="px-4 py-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-900">{r.ReceiverName}</p>
                <p className="truncate text-12 text-ink-500">{[r.CourierNo, r.MobileNo].join(' · ')}</p>
                <p className="truncate text-12 text-ink-500">{[r.CourierName, r.TrackingNo, r.SentDate && fDate(r.SentDate)].filter(Boolean).join(' · ') || r.Items}</p>
              </div>
              <div className="shrink-0 text-right text-12"><Badge color={STATUS_TONE[r.Status]}>{r.Status}</Badge><div className="mt-1">{Number(r.Charge) ? charge(r) : null}</div></div>
            </div>
            <div className="mt-1 flex justify-end">{actions(r)}</div>
          </div>
        )}
        columns={[
          { label: 'Parcel No', sort: (r) => r.CourierId, render: (r) => <span className="font-mono text-brand-700">{r.CourierNo}</span> },
          { label: 'Receiver', sort: (r) => r.ReceiverName, render: (r) => <div><div className="font-medium">{r.ReceiverName}</div><div className="font-mono text-xs text-ink-400">{r.PatientCode}</div></div> },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: 'Contents', render: (r) => <span className="block max-w-[14rem] truncate" title={r.Items}>{r.Items}</span> },
          { label: 'Courier', sort: (r) => r.CourierName, render: (r) => (r.CourierName ? <div>{r.CourierName}<div className="font-mono text-xs text-ink-400">{r.TrackingNo}</div></div> : dash) },
          { label: 'Sent', sort: (r) => r.SentDate, render: (r) => fDate(r.SentDate) || dash },
          { label: 'Charge', className: '!text-right', render: charge },
          { label: 'Status', sort: (r) => r.Status, render: (r) => <span title={r.DeliveredDate ? `Delivered ${fDate(r.DeliveredDate)}` : undefined}><Badge color={STATUS_TONE[r.Status]}>{r.Status}</Badge></span> },
          { label: '', className: '!text-right whitespace-nowrap', render: actions },
        ]} />
      {edit && <CourierForm row={edit} onClose={() => setEdit(null)} onSaved={(parcel) => { setEdit(null); load(); if (parcel) setLabel({ parcel }); }} />}
    </div>
    {label && <div className="print-only"><Label parcel={label.parcel} clinic={fullClinic} /></div>}
    </>
  );
}
