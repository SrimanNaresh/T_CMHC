import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Check, MapPin, MessageSquareText, Save, Upload, Trash2, ShieldCheck, ShieldAlert, RefreshCw, Unlink, Plus, Smartphone } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fDateTime } from '../../lib/fmt';
import { WhatsAppIcon, WhatsAppLinkPanel, useWhatsAppLink, waNumber } from '../../lib/whatsapp';
import { Button, Card, Field, Input, PageHeader, Textarea, useToast } from '../../components/ui';
import BranchList from '../../components/BranchList';
import WhatsAppTemplates from '../../components/WhatsAppTemplates';

// One WhatsApp sender (slot 1 or 2): the saved number, its link-up and whether the phone that scanned the
// QR code is this same number (verified).
function useWhatsAppNumber(slot, f, saved) {
  const toast = useToast();
  const sfx = slot === 2 ? '2' : '';
  const no = waNumber(f[`WhatsAppNo${sfx}`]);
  const savedNo = waNumber(saved[`WhatsAppNo${sfx}`]);
  const dirty = no !== savedNo;
  const { st, connect } = useWhatsAppLink(!!savedNo && !dirty, slot);
  const [check, setCheck] = useState(null); // { verified, linked, verifiedAt, problem }
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    try { setCheck((await api.post('/whatsapp/verify', { Slot: slot })).data); } catch (e) { setCheck({ verified: false, problem: errMsg(e) }); }
  };
  // Check the linked phone against the saved number whenever it (re)connects or the number changes.
  useEffect(() => { if (st?.state === 'ready' && savedNo) verify(); else setCheck(null); }, [st?.state, st?.number, savedNo, saved[`WhatsAppVerifiedAt${sfx}`]]); // eslint-disable-line react-hooks/exhaustive-deps

  const unlink = async () => {
    if (!window.confirm(`Unlink WhatsApp${st?.number ? ` +${st.number}` : ''} from this app? Messages cannot be sent from this number until a phone is linked again.`)) return;
    setBusy(true);
    try { await api.post('/whatsapp/logout', { Slot: slot }); setCheck(null); toast('WhatsApp unlinked'); connect(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  const ready = !dirty && st?.state === 'ready';
  const verified = ready && !!check?.verified;
  const status = dirty ? { text: 'Not saved', cls: 'bg-amber-100 text-amber-800' }
    : !savedNo ? { text: 'Not set', cls: 'bg-ink-100 text-ink-600' }
      : verified ? { text: 'Verified', cls: 'bg-emerald-100 text-emerald-800' }
        : ready && check ? { text: 'Not verified', cls: 'bg-red-100 text-red-700' }
          : { text: 'Not linked', cls: 'bg-ink-100 text-ink-600' };
  return { slot, sfx, no, savedNo, dirty, st, connect, check, busy, verify, unlink, ready, verified, status };
}

// Where the chosen number stands: number saved, phone linked, verified.
function LinkProgress({ n }) {
  const at = n.verified ? 3 : n.ready ? 2 : n.savedNo && !n.dirty ? 1 : 0;
  return (
    <ol className="flex items-center gap-2 text-12 font-semibold">
      {['Save number', 'Link phone', 'Verified'].map((label, i) => (
        <li key={label} className={`flex items-center gap-1.5 ${i < 2 ? 'flex-1' : ''}`} aria-current={i === at ? 'step' : undefined}>
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-11 ${i < at ? 'bg-[#128C4A] text-white' : i === at ? 'bg-white text-[#128C4A] ring-2 ring-[#25D366]' : 'bg-white text-ink-500 ring-1 ring-ink-200'}`}>
            {i < at ? <Check size={13} /> : i + 1}
          </span>
          <span className={`whitespace-nowrap ${i <= at ? 'text-ink-800' : 'text-ink-500'}`}>{label}</span>
          {i < 2 && <span className={`hidden h-0.5 flex-1 rounded-full sm:block ${i < at ? 'bg-[#25D366]' : 'bg-ink-200'}`} />}
        </li>
      ))}
    </ol>
  );
}

function WhatsAppSetup({ f, setF, saved }) {
  const [slot, setSlot] = useState(1); // number shown in the form
  const [adding, setAdding] = useState(false);
  const n1 = useWhatsAppNumber(1, f, saved);
  const n2 = useWhatsAppNumber(2, f, saved);
  const has2 = adding || !!(f.WhatsAppNo2 || saved.WhatsAppNo2);
  const n = slot === 2 && has2 ? n2 : n1;
  const [noKey, ownerKey] = [`WhatsAppNo${n.sfx}`, `WhatsAppOwner${n.sfx}`];
  const owner = f[ownerKey] || 'Clinic';
  const both = !!n1.no && !!n2.no;
  const def = Number(f.WhatsAppDefault) === 2 ? 2 : 1;
  const addSecond = () => { setAdding(true); setSlot(2); };
  const removeSecond = () => { setAdding(false); setSlot(1); setF({ ...f, WhatsAppNo2: '', WhatsAppDefault: 1 }); };

  const tile = (x) => {
    const on = n.slot === x.slot;
    return (
      <button key={x.slot} type="button" aria-pressed={on} onClick={() => setSlot(x.slot)}
        className={`min-w-0 rounded-xl border px-3 py-2 text-left transition-colors ${on ? 'border-[#25D366] bg-[#25D366]/5 ring-1 ring-[#25D366]' : 'border-ink-200 bg-white hover:border-ink-300'}`}>
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-11 font-semibold text-ink-500">{f[`WhatsAppOwner${x.sfx}`] || 'Clinic'}{both && def === x.slot ? ' · Default' : ''}</span>
          <span className={`shrink-0 rounded-full px-2 text-11 font-semibold ${x.status.cls}`}>{x.status.text}</span>
        </span>
        <span className={`mt-0.5 block truncate text-12 font-bold tabular-nums sm:text-sm ${x.no ? 'text-ink-900' : 'text-ink-400'}`}>{x.no ? `+${x.no}` : x.slot === 2 ? 'Second number' : 'Add your number'}</span>
      </button>
    );
  };

  return (
    <div className="card-flush grid lg:grid-cols-2">
      {/* Left: the numbers */}
      <div className="p-4 sm:px-6">
        <div className="mb-3 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#25D366] text-white shadow-sm"><WhatsAppIcon size={22} /></span>
          <div>
            <h3 className="text-15 font-bold leading-tight text-ink-900">WhatsApp numbers</h3>
            <p className="text-12 text-ink-500">Send messages and images to patients from up to two numbers</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {tile(n1)}
          {has2 ? tile(n2) : (
            <button type="button" onClick={addSecond}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink-300 px-3 py-2 text-13 font-semibold text-ink-600 transition-colors hover:border-brand-400 hover:text-brand-700">
              <Plus size={15} /> Add second number
            </button>
          )}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div>
            <span className="label">Belongs to</span>
            <div className="inline-flex rounded-lg bg-ink-100 p-0.5" role="radiogroup" aria-label={`${n.slot === 2 ? 'Second number' : 'Number'} belongs to`}>
              {['Clinic', 'Doctor'].map((k) => (
                <button key={k} type="button" role="radio" aria-checked={owner === k} onClick={() => setF({ ...f, [ownerKey]: k })}
                  className={`rounded-md px-4 py-1 text-13 font-semibold transition-colors ${owner === k ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500 hover:text-ink-700'}`}>
                  {k}
                </button>
              ))}
            </div>
          </div>
          <Field label={`${owner} WhatsApp Number${n.slot === 2 ? ' 2' : ''}`} hint="10-digit mobile, or with country code">
            <Input key={n.slot} inputMode="tel" placeholder="e.g. 98765 01234" value={f[noKey] || ''} onChange={(e) => setF({ ...f, [noKey]: e.target.value })} />
          </Field>
        </div>
        {(both || n.slot === 2) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3">
            {both && (
              <label className="flex items-center gap-2 text-13 text-ink-700" title="The default number sends booking, check-in, follow-up and bill messages. Staff can pick the other number when writing to a patient.">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={def === n.slot} disabled={def === n.slot} onChange={() => setF({ ...f, WhatsAppDefault: n.slot })} />
                Default number for automatic messages
              </label>
            )}
            {n.slot === 2 && <Button variant="ghost" size="sm" icon={Trash2} className="ml-auto" onClick={removeSecond}>Remove second number</Button>}
          </div>
        )}
      </div>

      {/* Right: linking the phone of the chosen number */}
      <div className="flex flex-col gap-3 border-t border-ink-100 bg-gradient-to-br from-[#25D366]/10 to-teal-50/40 p-4 sm:px-6 lg:border-l lg:border-t-0">
        <LinkProgress n={n} />
        <div className="flex flex-1 flex-col justify-center gap-2">
          {(n.dirty || !n.savedNo) && (
            <div className="flex items-center gap-4 rounded-xl bg-white/80 p-4 ring-1 ring-ink-100">
              <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${n.dirty ? 'bg-amber-100 text-amber-700' : 'bg-[#25D366]/15 text-[#128C4A]'}`}>{n.dirty ? <Save size={22} /> : <Smartphone size={22} />}</span>
              <div>
                <p className="text-sm font-bold text-ink-900">{!n.dirty ? 'Start with your WhatsApp number' : n.no ? 'Save this number' : 'Save to remove this number'}</p>
                <p className="text-13 text-ink-600">{!n.dirty ? 'Enter the number and click Save, then link the phone here with a QR code.' : n.no ? 'Click Save, then link the phone here to verify it.' : 'Messages will no longer be sent from it.'}</p>
              </div>
            </div>
          )}
          {n.savedNo && !n.dirty && (
            <>
              <WhatsAppLinkPanel st={n.st} connect={n.connect} />
              {n.st?.state === 'qr' && <p className="text-12 text-ink-600">Scan with the WhatsApp of <b>+{n.savedNo}</b>. The scan verifies the number.</p>}
              {n.ready && n.check && (n.verified ? (
                <div className="flex flex-wrap items-center gap-4 rounded-xl bg-white/80 p-4 ring-1 ring-emerald-200">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"><ShieldCheck size={24} /></span>
                  <div className="min-w-[10rem] flex-1">
                    <p className="text-sm font-bold text-ink-900">+{n.savedNo} is verified</p>
                    <p className="text-13 text-ink-600">{n.check.verifiedAt ? `Linked since ${fDateTime(n.check.verifiedAt)}. ` : ''}Staff can send messages and images to patients.</p>
                  </div>
                  <Button size="sm" variant="ghost" icon={Unlink} loading={n.busy} onClick={n.unlink}>Unlink</Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-13 text-red-700">
                  <ShieldAlert size={16} />
                  <span className="min-w-[10rem] flex-1"><b>Not verified.</b> {n.check.problem}</span>
                  <Button size="sm" variant="ghost" icon={RefreshCw} onClick={n.verify}>Check again</Button>
                  <Button size="sm" variant="secondary" icon={Unlink} loading={n.busy} onClick={n.unlink}>Unlink</Button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  { label: 'Clinic Details', icon: Building2 },
  { label: 'Branches', icon: MapPin },
  { label: 'WhatsApp', icon: WhatsAppIcon },
  { label: 'Message Templates', icon: MessageSquareText },
];

// Wizard bar: joined arrows; every step can be opened directly. Filled = open step, tick = already
// filled in, amber dot = unsaved changes.
const ARROW = 14; // px, depth of the arrow point
const arrowShape = (i) => {
  const first = i === 0; const last = i === STEPS.length - 1;
  return `polygon(0 0, ${last ? '100% 0, 100% 100%' : `calc(100% - ${ARROW}px) 0, 100% 50%, calc(100% - ${ARROW}px) 100%`}, 0 100%${first ? '' : `, ${ARROW}px 50%`})`;
};
function Stepper({ step, onStep, done, unsaved }) {
  return (
    <nav aria-label="Clinic Profile steps" className="mb-3 overflow-hidden rounded-xl shadow-[0_2px_10px_-4px_rgba(15,23,42,0.18)]">
      <ol className="flex">
        {STEPS.map(({ label, icon: Icon }, i) => {
          const on = i === step;
          const tone = on ? 'bg-gradient-to-r from-brand-700 to-teal-600 text-white'
            : done[i] ? 'bg-teal-100 text-teal-800 hover:bg-teal-200' : 'bg-white text-ink-600 hover:bg-ink-50';
          return (
            // Each arrow tucks into the next one, leaving a thin even gap between them.
            <li key={label} className="min-w-0 flex-1" style={i ? { marginLeft: 4 - ARROW } : undefined}>
              <button type="button" onClick={() => onStep(i)} aria-current={on ? 'step' : undefined} style={{ clipPath: arrowShape(i) }}
                className={`flex h-full w-full flex-col items-center justify-center gap-1 px-3 py-1.5 sm:px-4 transition-colors focus:outline-none focus-visible:underline sm:h-10 sm:flex-row sm:gap-2.5 sm:py-0 ${tone}`}>
                <span className={`relative grid h-6 w-6 shrink-0 place-items-center rounded-full ${on ? 'bg-white text-brand-700' : done[i] ? 'bg-teal-600 text-white' : 'bg-ink-100 text-ink-600'}`}>
                  {!on && done[i] ? <Check size={14} strokeWidth={3} /> : <Icon size={14} />}
                  {unsaved[i] && <span title="Unsaved changes" className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />}
                </span>
                <span className="text-center text-11 font-semibold leading-tight sm:whitespace-nowrap sm:text-sm">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default function ClinicMaster() {
  const toast = useToast();
  const { refreshClinic, previewLogo } = useAuth();
  const [f, setF] = useState({});
  const [saved, setSaved] = useState({});
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [branches, setBranches] = useState(0); // how many branches there are
  const [templates, setTemplates] = useState(0); // how many message templates there are
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const [loaded, setLoaded] = useState(false);
  const load = () => api.get('/clinic').then((r) => { setF(r.data); setSaved(r.data); setLoaded(true); });
  // Leaving the page puts the saved logo back in the header if a new one was not saved.
  // If the server does not answer, it tries again until the details arrive.
  useEffect(() => {
    let timer; let live = true; let told = false;
    const first = () => load().catch((e) => {
      if (!live) return;
      if (!told) { told = true; toast(`Clinic details not loaded, trying again. ${errMsg(e)}`, 'error'); }
      timer = setTimeout(first, 3000);
    });
    first();
    return () => { live = false; clearTimeout(timer); refreshClinic(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setLogo = (Logo) => { setF((s) => ({ ...s, Logo })); previewLogo(Logo); };
  const logoChanged = (f.Logo || null) !== (saved.Logo || null);
  const onLogo = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so the same file can be picked again after Remove
    if (!file) return;
    if (file.size > 1024 * 1024) return toast('Logo must be under 1 MB', 'error');
    const rd = new FileReader();
    rd.onload = () => setLogo(rd.result);
    rd.readAsDataURL(file);
  };

  // Clinic Details and WhatsApp are one record and save together; branches and templates save on their own.
  const changed = Object.keys(f).filter((k) => (f[k] || '') !== (saved[k] || ''));
  const unsaved = [changed.some((k) => !k.startsWith('WhatsApp')), false, changed.some((k) => k.startsWith('WhatsApp')), false];
  const dirty = changed.length > 0;
  const done = [!!saved.ClinicName, branches > 0, !!saved.WhatsAppNo || !!saved.WhatsAppNo2, templates > 0];

  const save = async () => {
    // Never save over the clinic's details with a form that was not filled from them.
    if (!loaded) { toast('Clinic details are still loading. Try again in a moment.', 'error'); return false; }
    if (!f.ClinicName?.trim()) { setStep(0); toast('Clinic Name is required', 'error'); return false; }
    setBusy(true);
    try { await api.put('/clinic', f); toast('Clinic details saved'); refreshClinic(); await load(); return true; } catch (e) { toast(errMsg(e), 'error'); return false; } finally { setBusy(false); }
  };
  // A changed WhatsApp number is saved first and stays on its step, where the phone is then linked.
  const canNext = step < 2 || (step === 2 && !unsaved[2]);
  const next = async () => { if (!dirty || await save()) setStep(step + 1); };

  return (
    <div className="fit w-full">
      <PageHeader title="Clinic Profile" subtitle="Shown on the login page, sidebar, printed bills and the printed letterhead" />
      <Stepper step={step} onStep={setStep} done={done} unsaved={unsaved} />
      {/* All steps stay mounted, so nothing typed is lost when moving between them. */}
      <div className={step === 0 ? '' : 'hidden'}><Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <Field label="Clinic Name" required><Input value={f.ClinicName || ''} onChange={set('ClinicName')} /></Field>
          <Field label="Doctor Name"><Input value={f.DoctorName || ''} onChange={set('DoctorName')} placeholder="e.g. Dr. A. Kumar" /></Field>
          <Field label="Regd. No."><Input value={f.RegdNo || ''} onChange={set('RegdNo')} placeholder="e.g. 123456" /></Field>
          <Field label="Qualification"><Input value={f.Qualification || ''} onChange={set('Qualification')} placeholder="e.g. MBBS, MD" /></Field>
          <Field label="Contact No"><Input value={f.ContactNo || ''} onChange={set('ContactNo')} /></Field>
          <Field label="Email ID"><Input type="email" value={f.EmailId || ''} onChange={set('EmailId')} /></Field>
          <Field label="Designation"><Input value={f.Designation || ''} onChange={set('Designation')} placeholder="e.g. Consultant Physician" /></Field>
          <Field label="App Name"><Input value={f.AppName || ''} onChange={set('AppName')} /></Field>
          <Field label="Logo">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm ring-1 ring-ink-200">
                <img src={f.Logo || '/logo.svg'} alt="Clinic logo" className="h-full w-full object-contain" />
              </div>
              <label className="cursor-pointer">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-ink-300 px-3 py-2 text-sm hover:bg-ink-50"><Upload size={15} /> Upload</span>
                <input type="file" accept="image/*" className="hidden" onChange={onLogo} />
              </label>
              {f.Logo && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setLogo(null)}>Remove</Button>}
            </div>
            {logoChanged && <p className="mt-1.5 text-12 font-medium text-amber-700">Click Save to keep this change.</p>}
          </Field>
          <Field label="Address" className="sm:col-span-full xl:col-span-3"><Textarea rows={2} value={f.Address || ''} onChange={set('Address')} /></Field>
        </div>
      </Card></div>
      <div className={step === 1 ? 'fit-box' : 'hidden'}><Card className="fit-scroll !pb-4 !pt-4"><BranchList onCount={setBranches} /></Card></div>
      <div className={step === 2 ? '' : 'hidden'}><WhatsAppSetup f={f} setF={setF} saved={saved} /></div>
      <div className={step === 3 ? 'fit-box' : 'hidden'}><Card className="fit-scroll"><WhatsAppTemplates onCount={setTemplates} /></Card></div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {step > 0 && <Button variant="secondary" icon={ArrowLeft} onClick={() => setStep(step - 1)}>Back</Button>}
        <div className="ml-auto flex items-center gap-2">
          {(step === 0 || step === 2 || dirty) && <Button variant={canNext ? 'secondary' : 'primary'} icon={Save} loading={busy} disabled={!dirty} onClick={save}>Save</Button>}
          {canNext && <Button disabled={busy} onClick={next}>{dirty ? 'Save & Next' : 'Next'} <ArrowRight size={16} /></Button>}
        </div>
      </div>
    </div>
  );
}
