import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Printer, Receipt, Save, Truck } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fDate, fDateTime, money, today } from '../../lib/fmt';
import { canSee } from '../../lib/menu';
import { printSheet } from '../../lib/print';
import { WhatsAppIcon, waNumber } from '../../lib/whatsapp';
import { Button, Field, Input, Modal, Select, Table, useToast } from '../../components/ui';
import BillingHeader from './BillingHeader';

const hasWa = (mobile) => waNumber(mobile).length >= 11;

function BillPrint({ bill, clinic }) {
  return (
    <div className="mx-auto max-w-md bg-white px-2 text-sm text-ink-800">
      <div className="flex items-center gap-3 border-b-2 border-ink-800 pb-3">
        {clinic.Logo && <img src={clinic.Logo} alt="" className="h-14 w-14 object-contain" />}
        <div className="flex-1">
          <div className="text-lg font-bold">{clinic.ClinicName}</div>
          {clinic.DoctorName && <div>{clinic.DoctorName}</div>}
          <div className="text-xs text-ink-600">{clinic.Address}</div>
          <div className="text-xs text-ink-600">{[clinic.ContactNo, clinic.EmailId].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <div className="my-3 text-center font-semibold tracking-wide">RECEIPT</div>
      <div className="grid grid-cols-2 gap-y-1 text-xs">
        <div>Bill No: <b>{bill.BillNo}</b></div><div className="text-right">Date: {fDateTime(bill.BillDate)}</div>
        <div>Patient ID: <b>{bill.PatientCode}</b></div><div className="text-right">Mobile: {bill.MobileNo}</div>
        <div className="col-span-2">Name: <b>{bill.PatientName}</b> {bill.Age ? `(${bill.Age} yrs)` : ''}</div>
        {bill.DoctorName && <div className="col-span-2">Doctor: {bill.DoctorName}</div>}
      </div>
      <table className="mt-3 w-full border-y border-ink-300 text-xs">
        <tbody>
          <tr><td className="py-1.5">Doctor Fee</td><td className="py-1.5 text-right">{money(bill.DoctorFee)}</td></tr>
          {bill.treatments?.length ? bill.treatments.map((t, i) => (
            <tr key={i}><td className="py-1 pl-2 text-ink-600">{t.TreatmentName}</td><td className="py-1 text-right text-ink-600">{money(t.Fee)}</td></tr>
          )) : null}
          <tr><td className="py-1.5">{bill.treatments?.length ? 'Treatment Fee' : 'Medicine Fee'}</td><td className="py-1.5 text-right">{money(bill.TreatmentFee)}</td></tr>
          {Number(bill.Discount) > 0 && <tr><td className="py-1.5">Discount</td><td className="py-1.5 text-right">- {money(bill.Discount)}</td></tr>}
          <tr className="border-t border-ink-300 text-sm font-bold"><td className="py-2">Net Amount</td><td className="py-2 text-right">{money(bill.NetAmount)}</td></tr>
        </tbody>
      </table>
      <div className="mt-2 text-xs">Paid by: {bill.PaymentMode}</div>
      <div className="mt-7 text-right text-xs print:mt-16">Authorised Signature</div>
      <div className="mt-2 text-center text-xs text-ink-500">Thank you. Get well soon!</div>
    </div>
  );
}

// Fees of one completed visit. The amounts start from the visit and can be changed.
function BillForm({ visit, onClose, onSaved }) {
  const toast = useToast();
  const amount = (v) => (Number(v) ? String(v) : '');
  const [f, setF] = useState({ DoctorFee: amount(visit.DoctorFee), TreatmentFee: amount(visit.TreatmentFee), Discount: '', PaymentMode: 'Cash' });
  const [busy, setBusy] = useState(false);
  const total = Number(f.DoctorFee || 0) + Number(f.TreatmentFee || 0);
  const net = total - Number(f.Discount || 0);

  const save = async (e) => {
    e.preventDefault();
    const andPrint = e.nativeEvent.submitter?.value === 'print';
    if (net < 0) { toast('Discount cannot be more than the total', 'error'); return; }
    if (total === 0 && !window.confirm('No fee is entered. Save this bill for ₹ 0?')) return;
    setBusy(true);
    try {
      const r = await api.post('/bills', { ...f, VisitId: visit.VisitId, PatientId: visit.PatientId });
      toast('Bill saved');
      onSaved(r.data.BillId, andPrint);
    } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };
  const box = (k, label, extra = {}) => <Field label={`${label} (₹)`}><Input type="number" min="0" max="10000000" step="0.01" placeholder="0" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></Field>;

  return (
    <Modal open width="max-w-2xl" onClose={onClose} title={`New bill – ${visit.PatientName}`}
      footer={(
        <>
          <Button variant="secondary" className="max-sm:hidden" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="bill-form" variant="secondary" icon={Save} disabled={busy}>Save</Button>
          <Button type="submit" form="bill-form" value="print" icon={Printer} loading={busy}>Save &amp; print</Button>
        </>
      )}>
      <p className="mb-3 text-13 text-ink-500">{[visit.PatientCode, visit.MobileNo, `Visit ${fDateTime(visit.VisitDate)}`, visit.DoctorName].filter(Boolean).join(' · ')}</p>
      <form id="bill-form" onSubmit={save} className="grid grid-cols-2 gap-x-4 gap-y-3">
        {box('DoctorFee', 'Doctor fee', { autoFocus: true })}
        {box('TreatmentFee', 'Medicine fee')}
        {box('Discount', 'Discount')}
        <Field label="Payment"><Select value={f.PaymentMode} onChange={(e) => setF({ ...f, PaymentMode: e.target.value })}><option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option></Select></Field>
        <div className="col-span-2 flex items-center justify-between rounded-lg bg-brand-50 px-4 py-2.5">
          <span className="text-13 font-semibold text-ink-700">Net amount</span>
          <span className={`text-xl font-bold tabular-nums ${net < 0 ? 'text-red-600' : 'text-brand-800'}`}>{money(net)}</span>
        </div>
      </form>
    </Modal>
  );
}

export default function PatientBill() {
  const { clinic, screens } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [show, setShow] = useState('pending'); // 'pending' = completed visits without a bill | 'bills'
  const [q, setQ] = useState({ from: today(), to: today(), search: '' });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [visit, setVisit] = useState(null);
  const [print, setPrint] = useState(null); // the open receipt; now: true = print it straight away
  const [fullClinic, setFullClinic] = useState(clinic || {});
  const [sendingId, setSendingId] = useState(null);

  const load = (isLive = () => true) => api.get(show === 'bills' ? '/bills' : '/billing/pending', { params: { ...q, search: q.search.trim() } })
    .then((r) => isLive() && setRows(r.data)).catch((e) => { if (isLive()) { setRows([]); toast(errMsg(e), 'error'); } }).finally(() => isLive() && setLoading(false));
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => load(() => live), q.search ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [show, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get('/clinic').then((r) => r.data && setFullClinic(r.data)).catch(() => {}); }, []);

  const change = (next) => { setRows([]); setLoading(true); setShow(next); };
  useEffect(() => { if (print?.now) printSheet(); }, [print]);
  const openPrint = (id, now = false) => api.get(`/bills/${id}`).then((r) => setPrint({ ...r.data, now })).catch((e) => toast(errMsg(e), 'error'));
  // The server makes the PDF and sends it from the clinic's linked WhatsApp to the patient's saved number.
  const sendWa = async (row) => {
    if (sendingId) return;
    setSendingId(row.BillId);
    try {
      await api.post('/whatsapp/send-bill', { BillId: row.BillId });
      toast(`Bill ${row.BillNo} (PDF) sent to ${row.PatientName} on WhatsApp`);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setSendingId(null); }
  };

  const bills = show === 'bills';
  const right = '!text-right whitespace-nowrap';
  const actions = (r) => (
    <span className="inline-flex items-center justify-end gap-1">
      {canSee(screens, 'courier') && <Button size="sm" variant="ghost" icon={Truck} title="Send by courier" aria-label={`Send a parcel to ${r.PatientName}`} onClick={() => nav('/billing/courier', { state: { patientId: r.PatientId } })} />}
      {hasWa(r.MobileNo) && (
        <button type="button" onClick={() => sendWa(r)} disabled={!!sendingId} title="Send bill on WhatsApp" aria-label={`Send bill ${r.BillNo} to ${r.PatientName} on WhatsApp`}
          className="grid h-7 w-7 place-items-center rounded-lg text-[#1DA851] transition-colors hover:bg-[#25D366]/15 disabled:cursor-not-allowed disabled:opacity-60">
          {sendingId === r.BillId ? <Loader2 size={14} className="animate-spin" /> : <WhatsAppIcon size={15} />}
        </button>
      )}
      <Button size="sm" variant="ghost" icon={Printer} title="View and print" aria-label={`View and print bill ${r.BillNo}`} onClick={() => openPrint(r.BillId)} />
    </span>
  );
  const code = { label: 'Patient ID', sort: (r) => r.PatientCode, render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> };
  const name = { label: 'Patient Name', sort: (r) => r.PatientName, render: (r) => <span className="font-medium">{r.PatientName}</span> };
  const dates = q.from === q.to ? `on ${fDate(q.from).replace(/-/g, '\u2011')}` : 'on these dates';

  return (
    <>
      <div className="fit no-print">
        <BillingHeader title="Patient Bill" subtitle="Bills for completed visits" />
        <Table keyField={bills ? 'BillId' : 'VisitId'} rows={rows} loading={loading}
          empty={q.search.trim() ? 'No matching patient' : bills ? `No bills ${dates}` : `No completed visits waiting for a bill ${dates}`}
          top={(
            <div className="filter-form grid items-end gap-3 sm:grid-cols-[170px_150px_150px_1fr]">
              <Field label="Show"><Select value={show} onChange={(e) => change(e.target.value)}><option value="pending">To bill</option><option value="bills">Billed</option></Select></Field>
              <Field label="From"><Input type="date" max={q.to} value={q.from} onChange={(e) => { const v = e.target.value || today(); setQ({ ...q, from: v, to: q.to < v ? v : q.to }); }} /></Field>
              <Field label="To"><Input type="date" min={q.from} value={q.to} onChange={(e) => { const v = e.target.value || today(); setQ({ ...q, to: v, from: q.from > v ? v : q.from }); }} /></Field>
              <Field label="Search"><Input placeholder={`Name, mobile${bills ? ', bill no' : ''} or Patient ID`} value={q.search} onChange={(e) => setQ({ ...q, search: e.target.value })} /></Field>
            </div>
          )}
          phone={(r) => (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-900">{r.PatientName}</p>
                <p className="truncate text-12 text-ink-500">{[bills ? r.BillNo : r.PatientCode, r.MobileNo].filter(Boolean).join(' · ')}</p>
                {bills && <p className="text-12 text-ink-500"><b className="font-semibold text-ink-800">{money(r.NetAmount)}</b> · {r.PaymentMode}</p>}
              </div>
              {bills ? actions(r) : <Button size="sm" icon={Receipt} onClick={() => setVisit(r)}>Bill</Button>}
            </div>
          )}
          columns={bills ? [
            { label: 'Bill No', sort: (r) => r.BillNo, render: (r) => <span className="font-mono">{r.BillNo}</span> },
            { label: 'Date', sort: (r) => r.BillDate, render: (r) => fDate(r.BillDate) },
            code, name, { label: 'Mobile No', key: 'MobileNo' },
            { label: 'Doctor Fee', className: right, render: (r) => money(r.DoctorFee) },
            { label: 'Medicine Fee', className: right, render: (r) => money(r.TreatmentFee) },
            { label: 'Discount', className: right, render: (r) => money(r.Discount) },
            { label: 'Net', className: `${right} font-semibold`, sort: (r) => Number(r.NetAmount), render: (r) => money(r.NetAmount) },
            { label: 'Payment', key: 'PaymentMode' },
            { label: '', className: right, render: actions },
          ] : [
            code, name, { label: 'Mobile No', key: 'MobileNo' },
            { label: 'Visit', sort: (r) => r.VisitDate, render: (r) => fDateTime(r.VisitDate) },
            { label: 'Doctor', key: 'DoctorName' },
            { label: 'Doctor Fee', className: right, render: (r) => money(r.DoctorFee) },
            { label: '', className: right, render: (r) => <Button size="sm" icon={Receipt} onClick={() => setVisit(r)}>Bill</Button> },
          ]} />
        {bills && rows.length > 0 && <p className="pt-2 text-right text-13 text-ink-600">{rows.length} {rows.length === 1 ? 'bill' : 'bills'} · Total <b className="text-ink-900">{money(rows.reduce((s, b) => s + Number(b.NetAmount || 0), 0))}</b></p>}
      </div>

      {visit && <BillForm visit={visit} onClose={() => setVisit(null)} onSaved={(id, andPrint) => { setVisit(null); load(); openPrint(id, andPrint); }} />}
      <Modal open={!!print} title={`Bill ${print?.BillNo || ''}`} onClose={() => setPrint(null)} width="max-w-lg"
        footer={print && (
          <>
            {hasWa(print.MobileNo)
              ? <Button variant="secondary" loading={sendingId === print.BillId} onClick={() => sendWa(print)}><span className="text-[#1DA851]"><WhatsAppIcon size={16} /></span> Send on WhatsApp</Button>
              : <span className="mr-auto text-12 text-ink-500">No valid mobile number for WhatsApp</span>}
            <Button icon={Printer} onClick={printSheet}>Print</Button>
          </>
        )}>
        {print && <BillPrint bill={print} clinic={fullClinic} />}
      </Modal>
      {print && <div className="print-only"><BillPrint bill={print} clinic={fullClinic} /></div>}
    </>
  );
}
