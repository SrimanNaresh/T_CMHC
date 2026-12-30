import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, Copy, HeartPulse, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fDateTime, isoDate, today } from '../../lib/fmt';
import { VOICE_LANGS, canSpeak } from '../../lib/speech';
import { vitalSummary } from '../../lib/vitals';
import { AssessmentSummary, assessmentCount } from '../../components/AssessmentForm';
import CreatableSelect from '../../components/CreatableSelect';
import FollowUpPlanner, { customPlan, emptyPlan } from '../../components/FollowUpPlanner';
import { Files } from '../../components/PatientFiles';
import VitalsModal from '../../components/VitalsModal';
import VoiceTextarea from '../../components/VoiceTextarea';
import { Badge, Button, Field, Input, Select, Spinner, Textarea, useToast } from '../../components/ui';

/* The doctor's page for one visit. What is entered is saved in Visit.AssessmentData:
   chiefComplaints, presentHistory, pastHistory, diagnosis, advice (text) and prescription (list of RX_FIELDS).
   Examination notes go to Visit.AssessmentNotes. Older visits may hold more keys; those are kept as they are. */
const TABS = [['previous', 'Previous visits'], ['vitals', 'Vital signs'], ['complaints', 'Complaints & diagnosis'], ['rx', 'Prescription'], ['advice', 'Advice']];
const TEXTS = ['chiefComplaints', 'presentHistory', 'pastHistory', 'diagnosis', 'advice'];
// The first headings of the Complaints & diagnosis tab, each with its own place in the visit (examNotes is
// Visit.AssessmentNotes). The clinic can add, rename and delete headings: text under any other heading is kept
// in AssessmentData.moreNotes as [{ heading, text }], so changing the list never changes a saved visit.
const HEADINGS = [['chiefComplaints', 'Chief complaints'], ['diagnosis', 'Diagnosis'], ['presentHistory', 'Present history'], ['pastHistory', 'Past history'], ['examNotes', 'Examination notes']];
const keyOf = (label) => HEADINGS.find(([, l]) => l.toLowerCase() === label.toLowerCase())?.[0];
const moreOf = (d) => (Array.isArray(d?.moreNotes) ? d.moreNotes.filter((x) => x && str(x.heading)) : []);
const RX_FIELDS = ['medicine', 'potency', 'dose', 'timing', 'food', 'days', 'note'];
const POTENCIES = ['Q', '3X', '6X', '12X', '6C', '30C', '200C', '1M', '10M', '50M', 'CM', '0/1', '0/2', '0/3'];
const DOSES = ['3 pills', '4 pills', '5 pills', '6 pills', '1 tablet', '2 tablets', '5 drops', '10 drops', '1 dose'];
const TIMINGS = ['Once a day', 'Twice a day', '3 times a day', '4 times a day', 'Morning', 'Night', 'Every 2 hours', 'Once a week', 'When needed'];
const MAX_RX = 40;

const str = (v) => String(v ?? '').trim();
const blankRx = () => Object.fromEntries(RX_FIELDS.map((k) => [k, '']));
const rxOf = (d) => (Array.isArray(d?.prescription) ? d.prescription.filter((x) => x && typeof x === 'object') : []);
const filledRx = (list) => list.map((x) => Object.fromEntries(RX_FIELDS.map((k) => [k, str(x[k])]))).filter((x) => RX_FIELDS.some((k) => x[k]));
const rxLine = (x) => [x.dose, x.timing, x.food, x.days && `${x.days} ${Number(x.days) === 1 ? 'day' : 'days'}`, x.note].filter(Boolean).join(' · ');
const emptyForm = () => ({ ad: {}, notes: '', rx: [blankRx()], plan: emptyPlan() });
// Only what was entered, for saving and for noticing unsaved changes.
const contentOf = (f) => {
  const ad = { ...f.ad };
  TEXTS.forEach((k) => { if (str(ad[k])) ad[k] = str(ad[k]); else delete ad[k]; });
  const more = moreOf(ad).filter((x) => str(x.text)).map((x) => ({ heading: str(x.heading), text: str(x.text) }));
  if (more.length) ad.moreNotes = more; else delete ad.moreNotes;
  const rx = filledRx(f.rx);
  if (rx.length) ad.prescription = rx; else delete ad.prescription;
  return { ad, notes: str(f.notes), dates: f.plan.dates };
};

function Block({ title, children }) {
  return (
    <section className="min-w-0">
      <h4 className="mb-0.5 text-11 font-bold uppercase tracking-wide text-brand-800">{title}</h4>
      <div className="whitespace-pre-wrap break-words text-13 text-ink-800">{children}</div>
    </section>
  );
}

// One earlier visit: a line with date and doctor that opens to everything recorded.
export function PastVisit({ v, startOpen }) {
  const [open, setOpen] = useState(startOpen);
  const d = v.AssessmentData || {};
  const rx = filledRx(rxOf(d));
  const vit = [vitalSummary(v), v.Comments].filter(Boolean).join(' · ');
  const other = Object.fromEntries(Object.entries(d).filter(([k]) => !TEXTS.includes(k) && !['prescription', 'moreNotes'].includes(k)));
  const texts = [['Complaints', d.chiefComplaints], ['Diagnosis', d.diagnosis], ['Present history', d.presentHistory], ['Past history', d.pastHistory], ['Examination notes', v.AssessmentNotes], ...moreOf(d).map((x) => [x.heading, x.text])].filter(([, t]) => str(t));
  return (
    <li className="overflow-hidden rounded-lg border border-ink-200">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 bg-ink-50 px-3 py-2 text-left hover:bg-brand-50">
        <ChevronDown size={16} className={`shrink-0 text-ink-500 transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="shrink-0 text-sm font-semibold text-ink-900">{fDate(v.VisitDate)}</span>
        <span className="min-w-0 truncate text-13 text-ink-500">{[v.DoctorName, v.VisitTokenNo && `#${v.VisitTokenNo}`, !open && str(d.diagnosis || moreOf(d).find((x) => /diagnosis/i.test(x.heading))?.text).replace(/\n/g, ', ')].filter(Boolean).join(' · ')}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-ink-200 p-3">
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            <Block title="Vital signs">{vit || <span className="text-ink-400">Not recorded</span>}</Block>
            {texts.map(([t, x]) => <Block key={t} title={t}>{str(x)}</Block>)}
            {rx.length > 0 && (
              <Block title="Prescription">
                <ol className="space-y-0.5">{rx.map((x, i) => <li key={i}>{i + 1}. <b className="font-semibold">{[x.medicine, x.potency].filter(Boolean).join(' ')}</b>{rxLine(x) && ` – ${rxLine(x)}`}</li>)}</ol>
              </Block>
            )}
            {str(d.advice) && <Block title="Advice">{str(d.advice)}</Block>}
            {v.FollowUpDates?.length > 0 && <Block title="Follow-up">{v.FollowUpDates.map(fDate).join(', ')}</Block>}
          </div>
          {assessmentCount(other) > 0 && <Block title="Other findings"><AssessmentSummary data={other} /></Block>}
          <div>
            <h4 className="border-b border-ink-100 pb-1 text-11 font-bold uppercase tracking-wide text-brand-800">Lab reports &amp; scans</h4>
            <Files id={v.PatientId} lab day={isoDate(v.VisitDate)} />
          </div>
        </div>
      )}
    </li>
  );
}

function VitalTiles({ v }) {
  const bmi = v.HeightCm && v.WeightKg ? (v.WeightKg / (v.HeightCm / 100) ** 2).toFixed(1) : null;
  const tiles = [
    ['Height', v.HeightCm, 'cm'], ['Weight', v.WeightKg, 'kg'], ['BMI', bmi, ''],
    ['BP left', v.LeftSys && `${v.LeftSys}/${v.LeftDia}`, 'mmHg'], ['BP right', v.RightSys && `${v.RightSys}/${v.RightDia}`, 'mmHg'],
    ['Pulse', v.PulseRate, 'bpm'], ['Temperature', v.TemperatureF, '°F'], [`Sugar${v.SugarType ? ` (${v.SugarType})` : ''}`, v.SugarValue, 'mg/dL'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
      {tiles.map(([label, value, unit]) => (
        <div key={label} className="rounded-lg border border-ink-100 bg-ink-50/60 px-2.5 py-1.5">
          <dt className="truncate text-11 text-ink-500" title={label}>{label}</dt>
          <dd className="text-15 font-semibold text-ink-900">{value ? <>{value} <span className="text-11 font-normal text-ink-500">{unit}</span></> : <span className="text-ink-300">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

const RX_COLS = 'lg:grid-cols-[1.5rem_minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_4.5rem_minmax(0,1.6fr)_2rem]';
function Prescription({ rows, setRows, medicines, last }) {
  const box = useRef(null);
  const set = (i, k, v) => setRows(rows.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const add = () => {
    setRows([...rows, blankRx()]);
    setTimeout(() => { const all = box.current?.querySelectorAll('[data-medicine]'); all?.[all.length - 1]?.focus(); }, 0);
  };
  const remove = (i) => setRows(rows.length === 1 ? [blankRx()] : rows.filter((_, j) => j !== i));
  // Label is shown on phones; on computers the heading row above names the columns.
  const cell = (label, className, input) => <label className={`min-w-0 ${className}`}><span className="label lg:sr-only">{label}</span>{input}</label>;
  return (
    <div ref={box}>
      {[['rx-medicines', medicines], ['rx-potency', POTENCIES], ['rx-dose', DOSES], ['rx-timing', TIMINGS]].map(([id, list]) => (
        <datalist key={id} id={id}>{list.map((x) => <option key={x} value={x} />)}</datalist>
      ))}
      <div className={`hidden gap-2 border-b border-ink-200 pb-1 text-11 font-semibold uppercase tracking-wide text-ink-500 lg:grid ${RX_COLS}`} aria-hidden="true">
        {['#', 'Medicine', 'Potency', 'Dose', 'When', 'Food', 'Days', 'Instructions', ''].map((t) => <span key={t}>{t}</span>)}
      </div>
      <ol className="max-lg:space-y-2">
        {rows.map((x, i) => (
          <li key={i} className={`grid grid-cols-6 items-end gap-2 max-lg:rounded-lg max-lg:border max-lg:border-ink-200 max-lg:p-2.5 lg:items-center lg:py-1 ${RX_COLS}`}>
            <span className="text-13 font-semibold text-ink-500 max-lg:hidden">{i + 1}</span>
            {cell(`Medicine ${i + 1}`, 'col-span-5 lg:col-span-1', <Input data-medicine list="rx-medicines" maxLength={200} placeholder="Medicine name" value={x.medicine} onChange={(e) => set(i, 'medicine', e.target.value)} />)}
            <button type="button" aria-label={`Remove medicine ${i + 1}`} title="Remove" onClick={() => remove(i)} className="grid h-8 w-8 place-items-center justify-self-end rounded-lg text-ink-400 hover:bg-red-50 hover:text-red-600 lg:order-last"><Trash2 size={16} /></button>
            {cell('Potency', 'col-span-3 lg:col-span-1', <Input list="rx-potency" maxLength={30} placeholder="30C" value={x.potency} onChange={(e) => set(i, 'potency', e.target.value)} />)}
            {cell('Dose', 'col-span-3 lg:col-span-1', <Input list="rx-dose" maxLength={60} placeholder="4 pills" value={x.dose} onChange={(e) => set(i, 'dose', e.target.value)} />)}
            {cell('When', 'col-span-3 lg:col-span-1', <Input list="rx-timing" maxLength={60} placeholder="Twice a day" value={x.timing} onChange={(e) => set(i, 'timing', e.target.value)} />)}
            {cell('Food', 'col-span-3 lg:col-span-1', <Select value={x.food} onChange={(e) => set(i, 'food', e.target.value)}><option value="">—</option><option>Before food</option><option>After food</option></Select>)}
            {cell('Days', 'col-span-2 lg:col-span-1', <Input inputMode="numeric" maxLength={3} placeholder="7" value={x.days} onChange={(e) => set(i, 'days', e.target.value.replace(/\D/g, ''))} />)}
            {cell('Instructions', 'col-span-4 lg:col-span-1', <Input maxLength={300} value={x.note} onChange={(e) => set(i, 'note', e.target.value)} />)}
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={Plus} disabled={rows.length >= MAX_RX} onClick={add}>Add medicine</Button>
        {last && (
          <Button size="sm" variant="ghost" icon={Copy} title="Adds the medicines of the last prescription to this list"
            onClick={() => setRows([...filledRx(rows), ...filledRx(rxOf(last.AssessmentData))].slice(0, MAX_RX))}>Repeat {fDate(last.VisitDate)} prescription</Button>
        )}
      </div>
    </div>
  );
}

export default function ExamineVisit({ booking, onBack, onSaved }) {
  const toast = useToast();
  const editing = booking.Status === 'Examined'; // a completed visit opened again to correct it
  const [tab, setTab] = useState('previous');
  const [history, setHistory] = useState(null); // earlier visits, newest first; null = loading
  const [showAll, setShowAll] = useState(false);
  const [vitals, setVitals] = useState(null);
  const [editVitals, setEditVitals] = useState(false);
  const [medicines, setMedicines] = useState([]);
  const [headings, setHeadings] = useState(null); // the clinic's list [{ OptionId, Label }]; null = not loaded
  const [heads, setHeads] = useState([]); // headings ticked by the doctor; one with text is always open
  const [lang, setLangState] = useState(() => { try { return VOICE_LANGS.find(([k]) => k === localStorage.getItem('examine.voice'))?.[0] || 'en-IN'; } catch { return 'en-IN'; } });
  const setLang = (v) => { setLangState(v); try { localStorage.setItem('examine.voice', v); } catch { /* ignore */ } };
  const [f, setF] = useState(emptyForm);
  const [visit, setVisit] = useState(null); // the saved visit while editing
  const [draftAt, setDraftAt] = useState(null);
  const [ready, setReady] = useState(false); // saved entries loaded; nothing can be saved before that
  const [busy, setBusy] = useState(''); // '' | 'draft' | 'done'
  const saved = useRef(JSON.stringify(contentOf(emptyForm())));
  const setText = (k) => (e) => setF((s) => ({ ...s, ad: { ...s.ad, [k]: e.target.value } }));

  useEffect(() => {
    let live = true;
    const fill = (form) => { setF(form); saved.current = JSON.stringify(contentOf(form)); };
    const loadPast = api.get('/visits', { params: { patientId: booking.PatientId } }).then((r) => r.data.filter((v) => v.BookingId !== booking.BookingId));
    loadPast.then((list) => live && setHistory(list)).catch((e) => { if (live) { setHistory([]); toast(errMsg(e), 'error'); } });
    api.get(`/bookings/${booking.BookingId}/vitals`).then((r) => live && setVitals(r.data)).catch((e) => live && toast(errMsg(e), 'error'));
    api.get('/assessment-options').then((r) => live && setHeadings(r.data.filter((o) => o.Field === 'noteHeading'))).catch((e) => live && toast(errMsg(e), 'error'));
    api.get('/medicines').then((r) => live && setMedicines(r.data)).catch(() => {}); // only suggestions
    (async () => {
      try {
        if (editing) {
          const { data: v } = await api.get(`/visits/by-booking/${booking.BookingId}`);
          if (!live) return;
          const ad = v.AssessmentData || {};
          setVisit(v);
          fill({ ad, notes: v.AssessmentNotes || '', rx: rxOf(ad).length ? rxOf(ad).map((x) => ({ ...blankRx(), ...x })) : [blankRx()], plan: v.FollowUpDates?.length ? customPlan(v.FollowUpDates) : emptyPlan() });
        } else {
          const { data: d } = await api.get(`/bookings/${booking.BookingId}/draft`);
          if (!live) return;
          if (d.Data) {
            const { ad = {}, notes = '', dates = [] } = d.Data;
            setDraftAt(d.SavedAt);
            fill({ ad, notes, rx: rxOf(ad).length ? rxOf(ad).map((x) => ({ ...blankRx(), ...x })) : [blankRx()], plan: dates.length ? customPlan(dates) : emptyPlan() });
          } else {
            // A new visit carries forward the follow-up dates still to come from the last visit.
            const left = ((await loadPast.catch(() => []))[0]?.FollowUpDates || []).filter((x) => x > today());
            if (!live) return;
            if (left.length) fill({ ...emptyForm(), plan: customPlan(left) });
          }
        }
        setReady(true);
      } catch (e) { if (live) toast(errMsg(e), 'error'); }
    })();
    return () => { live = false; };
  }, [booking.BookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = () => ready && JSON.stringify(contentOf(f)) !== saved.current;
  const back = () => { if (!dirty() || window.confirm('Go back without saving what you entered?')) onBack(); };

  const saveDraft = async () => {
    setBusy('draft');
    try {
      const content = contentOf(f);
      await api.put(`/bookings/${booking.BookingId}/draft`, { Data: content });
      saved.current = JSON.stringify(content);
      setDraftAt(true);
      toast(`Draft saved for ${booking.PatientName}`);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(''); }
  };
  const complete = async () => {
    const c = contentOf(f);
    const noName = (c.ad.prescription || []).findIndex((x) => !x.medicine);
    if (noName >= 0) { setTab('rx'); toast(`Prescription line ${noName + 1}: enter the medicine name`, 'error'); return; }
    if (!editing && !c.notes && !TEXTS.some((k) => c.ad[k]) && !c.ad.moreNotes && !c.ad.prescription) { setTab('complaints'); toast('Enter the complaints, diagnosis, prescription or advice first', 'error'); return; }
    setBusy('done');
    const body = { AssessmentNotes: c.notes, AssessmentData: c.ad, FollowUpDates: c.dates };
    try {
      if (editing) await api.put(`/visits/${visit.VisitId}`, { ...body, DoctorFee: visit.DoctorFee, treatments: visit.treatments });
      else await api.post('/visits', { ...body, DoctorFee: booking.DoctorFee, treatments: [], BookingId: booking.BookingId, PatientId: booking.PatientId, DoctorId: booking.DoctorId });
      toast(editing ? `Visit updated for ${booking.PatientName}` : `Visit completed for ${booking.PatientName}`);
      onSaved();
    } catch (e) { toast(errMsg(e), 'error'); setBusy(''); }
  };

  // A heading is known by its name.
  const textOf = (label) => {
    const k = keyOf(label);
    return (k === 'examNotes' ? f.notes : k ? f.ad[k] : moreOf(f.ad).find((x) => x.heading === label)?.text) || '';
  };
  const setTextOf = (label, v) => {
    const k = keyOf(label);
    setHeads((cur) => (cur.includes(label) ? cur : [...cur, label])); // stays open when its text is deleted
    setF((s) => {
      if (k === 'examNotes') return { ...s, notes: v };
      if (k) return { ...s, ad: { ...s.ad, [k]: v } };
      const more = moreOf(s.ad);
      return { ...s, ad: { ...s.ad, moreNotes: more.some((x) => x.heading === label) ? more.map((x) => (x.heading === label ? { ...x, text: v } : x)) : [...more, { heading: label, text: v }] } };
    });
  };
  const listed = headings ? headings.map((o) => o.Label) : HEADINGS.map(([, l]) => l);
  const inList = (label) => listed.some((l) => l.toLowerCase() === label.toLowerCase());
  // Headings written under in this visit stay available after they are deleted from the list.
  const extra = [...HEADINGS.map(([, l]) => l), ...moreOf(f.ad).map((x) => x.heading)].filter((l) => !inList(l) && str(textOf(l)));
  const openHeads = [...listed, ...extra].filter((l) => heads.includes(l) || str(textOf(l)));
  const pickHeads = (labels) => {
    const gone = openHeads.filter((l) => !labels.includes(l));
    const written = gone.filter((l) => str(textOf(l)));
    if (written.length && !window.confirm(`Remove ${written.join(', ')} and the text written in it?`)) return;
    gone.forEach((l) => setTextOf(l, ''));
    setHeads(labels);
  };
  const addHeading = async (label) => {
    try {
      const { data } = await api.post('/assessment-options', { Field: 'noteHeading', Label: label });
      setHeadings((cur) => [...(cur || []).filter((o) => o.OptionId !== data.OptionId), data]);
      setHeads((cur) => [...cur, data.Label]); // opens its text area
    } catch (e) { throw new Error(errMsg(e)); }
  };
  const renameHeading = async (o, label) => {
    try {
      const { data } = await api.put(`/assessment-options/${o.id}`, { Label: label });
      setHeadings((cur) => cur.map((x) => (x.OptionId === o.id ? data : x)));
      // What is written under it in this visit moves along; earlier visits keep the old name.
      if (openHeads.includes(o.value)) {
        const text = textOf(o.value);
        if (text) { setTextOf(o.value, ''); setTextOf(data.Label, text); }
        setHeads((cur) => [...cur.filter((l) => l !== o.value), data.Label]);
      }
    } catch (e) { throw new Error(errMsg(e)); }
  };
  const deleteHeading = async (o) => {
    if (!window.confirm(`Delete "${o.label}" from the list? Visits already saved keep their notes.`)) return;
    try {
      await api.delete(`/assessment-options/${o.id}`);
      setHeadings((cur) => cur.filter((x) => x.OptionId !== o.id));
      setHeads((cur) => cur.filter((l) => l !== o.value));
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  const now = contentOf(f);
  const counts = {
    previous: history?.length || 0,
    complaints: ['chiefComplaints', 'presentHistory', 'pastHistory', 'diagnosis'].filter((k) => now.ad[k]).length + (now.notes ? 1 : 0) + (now.ad.moreNotes?.length || 0),
    rx: now.ad.prescription?.length || 0,
    advice: (now.ad.advice ? 1 : 0) + now.dates.length,
  };
  const past = history || [];
  const area = (label, k, rows, extra) => <Field label={label}><Textarea rows={rows} maxLength={4000} className="block" value={f.ad[k] || ''} onChange={setText(k)} {...extra} /></Field>;

  return (
    <div className="fit w-full">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-base font-bold text-ink-900">Patient details {booking.BranchName && <span className="ml-1 text-13 font-normal text-ink-500">{booking.BranchName}</span>}</h2>
        <Button size="sm" variant="secondary" icon={ArrowLeft} onClick={back}>Back to queue</Button>
      </div>

      <div className="mb-2 flex items-center gap-3 rounded-xl border border-ink-100 bg-white px-3 py-2 shadow-card">
        <span className="shrink-0 rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-bold text-brand-800" title="Token No">{booking.VisitTokenNo ? `#${booking.VisitTokenNo}` : '—'}</span>
        <div className="min-w-0 flex-1 text-13 leading-snug text-ink-500">
          <span className="mr-2 text-15 font-bold text-ink-900">{booking.PatientName}</span>
          {[booking.PatientCode, [booking.Gender, booking.Age].filter((x) => x !== null && x !== '').join(' / '), booking.MobileNo, booking.BookingType].filter(Boolean).join(' · ')}
          {booking.Notes && <span className="block text-ink-700">Reason: {booking.Notes}</span>}
        </div>
        <Badge color={editing ? 'green' : draftAt ? 'amber' : 'blue'}>{editing ? 'Completed' : draftAt ? 'Draft' : 'Open'}</Badge>
      </div>

      <div role="tablist" aria-label="Visit" className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={(e) => { setTab(id); e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-13 font-semibold transition-colors ${tab === id ? 'border-transparent bg-gradient-to-b from-brand-900 to-teal-800 text-white' : 'border-ink-200 bg-white text-ink-800 hover:border-brand-300 hover:bg-brand-50'}`}>
            {label}
            {counts[id] > 0 && <span className={`rounded-full px-1.5 text-10 leading-4 ${tab === id ? 'bg-white/25' : 'bg-brand-50 text-brand-700'}`}>{counts[id]}</span>}
          </button>
        ))}
      </div>

      <div className="fit-box !flex-1 overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-card">
        <div role="tabpanel" className="fit-scroll flex-1 p-3 sm:p-4">
          {tab === 'previous' && (
            <>
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-ink-900">{showAll ? `All ${past.length} visits` : 'Last 5 visits'}</h3>
                {past.length > 5 && <button type="button" onClick={() => setShowAll(!showAll)} className="text-13 font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">{showAll ? 'Last 5 visits' : 'Full history'}</button>}
              </div>
              {history === null ? <Spinner /> : past.length === 0
                ? <p className="py-10 text-center text-13 text-ink-500">First visit: no earlier visits for this patient.</p>
                : <ul className="space-y-2">{(showAll ? past : past.slice(0, 5)).map((v, i) => <PastVisit key={v.VisitId} v={v} startOpen={i === 0} />)}</ul>}
            </>
          )}
          {tab === 'vitals' && (!vitals ? <Spinner /> : (
            <>
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="min-w-0 text-sm font-bold text-ink-900">Today&apos;s vital signs {vitals.VitalId && <span className="ml-1 text-12 font-normal text-ink-500">{fDateTime(vitals.TakenAt)}{vitals.TakenBy ? ` by ${vitals.TakenBy}` : ''}</span>}</h3>
                <Button size="sm" variant="secondary" icon={vitals.VitalId ? Pencil : HeartPulse} onClick={() => setEditVitals(true)}>{vitals.VitalId ? 'Edit' : 'Enter'}</Button>
              </div>
              <VitalTiles v={vitals} />
              {vitals.Comments && <p className="mt-2 text-13 text-ink-700"><b className="font-semibold">Comments:</b> {vitals.Comments}</p>}
              <h3 className="mb-1 mt-4 border-b border-ink-100 pb-1 text-sm font-bold text-ink-900">Lab reports &amp; scans</h3>
              {/* The entry window lists the files too, so this list is read again after it closes. */}
              <Files key={editVitals ? 'open' : 'closed'} id={booking.PatientId} canEdit lab />
            </>
          ))}
          {!ready && !['previous', 'vitals'].includes(tab) && <Spinner />}
          {ready && tab === 'complaints' && (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="w-full sm:w-[520px]">
                  <CreatableSelect multiple floating allowClear aria-label="Headings" placeholder="Select one or more headings…"
                    options={[...(headings || []).map((o) => ({ value: o.Label, label: o.Label, custom: true, id: o.OptionId })), ...[...(headings ? [] : listed), ...extra].map((l) => ({ value: l, label: l }))]}
                    value={openHeads} onChange={pickHeads}
                    onAdd={headings ? addHeading : undefined} onEdit={renameHeading} onDelete={deleteHeading} canAdd={(t) => (t.length > 100 ? 'At most 100 letters' : '')} />
                </div>
                {canSpeak ? (
                  <label className="flex items-center gap-1.5 text-12 text-ink-500">Voice language
                    <select value={lang} onChange={(e) => setLang(e.target.value)} className="rounded-lg border border-ink-200 bg-white px-1.5 py-1 text-12 font-medium text-ink-800">{VOICE_LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  </label>
                ) : <span className="text-12 text-ink-500">To speak instead of typing, open this page in Chrome or Edge.</span>}
              </div>
              {openHeads.length === 0
                ? <p className="py-8 text-center text-13 text-ink-500">Tick a heading in the list to open its text area.</p>
                : (
                  <div className={`grid gap-x-4 gap-y-2 ${openHeads.length > 1 ? 'md:grid-cols-2' : ''} ${openHeads.length > 2 ? 'xl:grid-cols-3' : ''}`}>
                    {openHeads.map((label) => (
                      <VoiceTextarea key={label} label={label} lang={lang} rows={openHeads.length > 3 ? 3 : 5} maxLength={4000} value={textOf(label)} onChange={(v) => setTextOf(label, v)}
                        onRemove={() => pickHeads(openHeads.filter((x) => x !== label))} />
                    ))}
                  </div>
                )}
            </>
          )}
          {ready && tab === 'rx' && <Prescription rows={f.rx} setRows={(rx) => setF((s) => ({ ...s, rx }))} medicines={medicines} last={past.find((v) => filledRx(rxOf(v.AssessmentData)).length)} />}
          {ready && tab === 'advice' && (
            <>
              {area('Advice to the patient', 'advice', 4, { placeholder: 'Diet, rest, things to avoid…' })}
              <h3 className="mb-2 mt-3 border-t border-ink-100 pt-3 text-sm font-bold text-ink-900">Next visit</h3>
              <FollowUpPlanner plan={f.plan} setPlan={(plan) => setF((s) => ({ ...s, plan }))} />
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-ink-100 bg-ink-50/60 px-3 py-2 sm:px-4 max-sm:[&>*]:min-w-0 max-sm:[&>*]:flex-1 max-sm:[&>*]:!px-2">
          {!editing && <Button variant="secondary" icon={Save} loading={busy === 'draft'} disabled={!ready || !!busy} onClick={saveDraft}>Save draft</Button>}
          <Button icon={CheckCircle2} loading={busy === 'done'} disabled={!ready || !!busy} onClick={complete}>{editing ? 'Update visit' : 'Complete visit'}</Button>
        </div>
      </div>
      <VitalsModal bookingId={editVitals ? booking.BookingId : null} onClose={() => setEditVitals(false)} onSaved={setVitals} />
    </div>
  );
}
