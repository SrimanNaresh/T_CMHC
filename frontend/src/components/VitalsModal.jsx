import { useEffect, useState } from 'react';
import { FolderOpen, Save } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { fDateTime } from '../lib/fmt';
import { RANGES, SUGAR_TYPES, VITAL_FIELDS, vitalErrors } from '../lib/vitals';
import { Files } from './PatientFiles';
import { Button, Input, Modal, Select, Spinner, Textarea, useToast } from './ui';

const pickFields = (v) => Object.fromEntries(VITAL_FIELDS.map((k) => [k, v[k] === null || v[k] === undefined ? '' : String(v[k])]));

function Label({ children, unit }) {
  return <span className="label whitespace-nowrap">{children}{unit && <span className="font-normal text-ink-500"> ({unit})</span>}</span>;
}

// Vital signs of one visit, with the patient's lab reports and scans below.
// bookingId = the visit (null = closed). onSaved(row) runs after saving.
export default function VitalsModal({ bookingId, onClose, onSaved }) {
  const toast = useToast();
  const [visit, setVisit] = useState(null);
  const [f, setF] = useState({});
  const [seen, setSeen] = useState({}); // boxes already left, so a value is not marked wrong while it is typed
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setVisit(null); setSeen({});
    if (!bookingId) return undefined;
    let live = true;
    api.get(`/bookings/${bookingId}/vitals`).then((r) => { if (live) { setF(pickFields(r.data)); setVisit(r.data); } })
      .catch((e) => { if (live) { toast(errMsg(e), 'error'); onClose(); } });
    return () => { live = false; };
  }, [bookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = visit && JSON.stringify(f) !== JSON.stringify(pickFields(visit));
  const errors = vitalErrors(f);
  const close = () => { if (!dirty || window.confirm('Close without saving the vital signs?')) onClose(); };

  const save = async (e) => {
    e.preventDefault();
    const bad = Object.keys(errors)[0];
    if (bad) {
      setSeen(Object.fromEntries(VITAL_FIELDS.map((k) => [k, true])));
      toast(errors[bad], 'error');
      document.getElementById(`vital-${bad}`)?.focus();
      return;
    }
    if (VITAL_FIELDS.every((k) => !f[k].trim())) { toast('Enter at least one vital sign', 'error'); return; }
    setBusy(true);
    try {
      const { data } = await api.put(`/bookings/${bookingId}/vitals`, f);
      toast(`Vital signs saved for ${data.PatientName}`);
      onSaved?.(data);
      onClose();
    } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };

  const num = (k, placeholder, extra = {}) => {
    const wrong = seen[k] && errors[k];
    return (
      <Input id={`vital-${k}`} aria-label={RANGES[k][0]} inputMode={RANGES[k][3] ? 'numeric' : 'decimal'} maxLength={5} autoComplete="off" placeholder={placeholder}
        aria-invalid={!!wrong} title={wrong || undefined} className={wrong ? '!border-red-500 !bg-red-50' : ''} value={f[k]}
        onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value.replace(RANGES[k][3] ? /\D/g : /[^\d.]/g, '') }))}
        onBlur={() => setSeen((s) => ({ ...s, [k]: true }))} {...extra} />
    );
  };
  const bp = (side) => (
    <div className="col-span-2">
      <Label unit="mmHg">{side[0]} – Blood pressure</Label>
      <div className="flex items-center gap-2">{num(`${side}Sys`, 'Sys')}<span className="font-semibold text-ink-500">/</span>{num(`${side}Dia`, 'Dia')}</div>
    </div>
  );

  return (
    <Modal open={!!bookingId} width="max-w-5xl" onClose={close}
      title={visit ? `Vital signs – ${visit.VisitTokenNo ? `#${visit.VisitTokenNo} ` : ''}${visit.PatientName}` : 'Vital signs'}
      footer={visit && (
        <>
          <span className="mr-auto min-w-0 truncate text-12 text-ink-500">{visit.VitalId ? `Taken ${fDateTime(visit.TakenAt)}${visit.TakenBy ? ` by ${visit.TakenBy}` : ''}` : visit.PatientCode}</span>
          <Button variant="secondary" onClick={close}>{visit.VitalId ? 'Close' : 'Later'}</Button>
          <Button type="submit" form="vitals-form" icon={Save} loading={busy} disabled={!dirty}>Save vital signs</Button>
        </>
      )}>
      {!visit ? <Spinner /> : (
        <>
          <form id="vitals-form" onSubmit={save} className="grid grid-cols-2 gap-x-5 gap-y-2.5 md:grid-cols-6">
            <div><Label unit="cm">Height</Label>{num('HeightCm', '30–250', { autoFocus: true })}</div>
            <div><Label unit="kg">Weight</Label>{num('WeightKg', '0.5–300')}</div>
            {bp('Left')}
            {bp('Right')}
            <div><Label unit="bpm">Pulse rate</Label>{num('PulseRate', '30–220')}</div>
            <div><Label unit="°F">Temperature</Label>{num('TemperatureF', '86–113')}</div>
            <div className="col-span-2">
              <Label unit="mg/dL">Blood sugar</Label>
              <div className="flex items-center gap-2">
                <Select aria-label="Blood sugar type" value={f.SugarType} onChange={(e) => setF((s) => ({ ...s, SugarType: e.target.value, SugarValue: e.target.value ? s.SugarValue : '' }))}>
                  <option value="">—</option>
                  {SUGAR_TYPES.map((t) => <option key={t}>{t}</option>)}
                </Select>
                {num('SugarValue', f.SugarType ? '20–800' : '', { disabled: !f.SugarType })}
              </div>
            </div>
            <label className="col-span-2 md:col-span-6">
              <Label>Comments</Label>
              <Textarea rows={1} maxLength={1000} className="block" value={f.Comments} onChange={(e) => setF((s) => ({ ...s, Comments: e.target.value }))} />
            </label>
          </form>

          <div className="mt-3 border-t-2 border-brand-800 pt-3">
            <div className="mb-2 flex items-center gap-2.5 border-b border-ink-100 pb-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><FolderOpen size={17} /></span>
              <div className="min-w-0">
                <h4 className="text-15 font-bold leading-tight text-ink-900">Lab Reports &amp; Scans</h4>
                <p className="text-12 text-ink-500">Attachments for {visit.PatientName}, saved with today&apos;s date in the patient&apos;s files</p>
              </div>
            </div>
            <Files key={visit.PatientId} id={visit.PatientId} canEdit lab />
          </div>
        </>
      )}
    </Modal>
  );
}
