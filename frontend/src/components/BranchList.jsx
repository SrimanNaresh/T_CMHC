import { lazy, Suspense, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, LocateFixed, MapPin, Phone, Search, Plus, Pencil, Trash2, Save, X } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { googleMapsUrl, isLink, parsePoint, toPoint } from '../lib/mapLink';
import FinYearSelect from './FinYearSelect';
import { firstPatientId } from '../lib/patientNo';
import { Button, Field, Input, Select, Textarea, useToast } from './ui';

const MapPicker = lazy(() => import('./MapPicker')); // the map library loads only when a branch form opens

const blank = { BranchId: null, BranchName: '', ContactNo: '', Address: '', Latitude: null, Longitude: null, PatientStartNo: '', PatientPrefix: '', PatientSuffix: '', FinYear: '' };
// Same order as the server: numbered ones first, the others by name.
const byName = (a, b) => a.BranchName.localeCompare(b.BranchName);
const sorted = (list) => [...list].sort((a, b) => (a.SortNo ?? 1e9) - (b.SortNo ?? 1e9) || byName(a, b));
// Which "Order by" choice the saved order is.
const orderOf = (list) => {
  if (list.every((b) => b.SortNo == null)) return 'name';
  return list.every((b, i) => !i || list[i - 1].BranchId < b.BranchId) ? 'added' : 'own';
};

const ARROW = 'grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:text-ink-300 disabled:hover:bg-transparent';

// Clinic Profile › Branches: add, edit and remove the places the doctor sees patients.
// onCount reports how many there are (the step is ticked when there is one).
export default function BranchList({ onCount }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(null); // branch being added / edited
  const [busy, setBusy] = useState(false);

  // If the server does not answer, it tries again until the list arrives.
  useEffect(() => {
    let timer; let live = true;
    const load = () => api.get('/branches').then((r) => { if (live) setRows(r.data.filter((b) => b.IsActive)); })
      .catch(() => { if (live) timer = setTimeout(load, 3000); });
    load();
    return () => { live = false; clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onCount?.(rows?.length || 0); }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // Map point: clicked or dragged on the map, or found from a place name, a Google Maps link or this device.
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(''); // 'find' | 'here'
  const point = form && toPoint(form.Latitude, form.Longitude);
  const setPoint = (p) => { const q = p && toPoint(p.lat, p.lng); setForm((s) => s && ({ ...s, Latitude: q?.lat ?? null, Longitude: q?.lng ?? null })); };
  const open = (b) => { setFind(''); setForm(b); };
  const search = async () => {
    const text = find.trim() || (form.Address || '').replace(/\s+/g, ' ').trim() || form.BranchName.trim();
    if (!text) return toast('Type a place name or paste a Google Maps link', 'error');
    const p = parsePoint(text);
    if (p) return setPoint(p);
    if (isLink(text)) return toast('This link has no location in it. Open it in the browser, then copy the full link from the address bar.', 'error');
    setFinding('find');
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&q=${encodeURIComponent(text)}`);
      if (!r.ok) throw new Error();
      const [hit] = await r.json();
      if (!hit) return toast('Place not found. Try only the area and city, e.g. R.S. Puram, Coimbatore', 'error');
      setPoint({ lat: hit.lat, lng: hit.lon });
      toast('Place found. Drag the pin to the exact spot.');
    } catch { toast('Search is not available now. Click the place on the map instead.', 'error'); } finally { setFinding(''); }
  };
  const here = () => {
    if (!navigator.geolocation) return toast('This browser cannot give its location', 'error');
    setFinding('here');
    navigator.geolocation.getCurrentPosition(
      (g) => { setFinding(''); setPoint({ lat: g.coords.latitude, lng: g.coords.longitude }); },
      () => { setFinding(''); toast('Location not available. Allow location for this site, or click the place on the map.', 'error'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  const setCode = (k) => (e) => setForm({ ...form, [k]: e.target.value.replace(/[^A-Za-z0-9/._-]/g, '') });
  const renamedYear = (from, to) => {
    const follow = (b) => (b?.FinYear === from ? { ...b, FinYear: to } : b);
    setRows((l) => l && l.map(follow));
    setForm(follow);
  };
  const firstId = form && firstPatientId(form);
  const save = async (e) => {
    e.preventDefault();
    if (!firstId && (form.PatientPrefix || form.PatientSuffix || form.FinYear)) return toast('Enter the Start Number for the Patient ID, e.g. 0001', 'error');
    setBusy(true);
    try {
      const { data } = await api.post('/branches', form);
      setRows((l) => sorted([...(l || []).filter((b) => b.BranchId !== data.BranchId), data]));
      toast(`Branch "${data.BranchName}" saved`);
      setForm(null);
    } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };
  // The order is used by every branch list in the app. `list` = the branches in their new order.
  const [ordering, setOrdering] = useState(false);
  const [own, setOwn] = useState(false); // "My own order" was picked, even if it looks like another one just now
  const saveOrder = async (list, az = false) => {
    const before = rows;
    setRows(list.map((b, i) => ({ ...b, SortNo: az ? null : i + 1 })));
    setOrdering(true);
    try { await api.put('/branches/order', { ids: az ? [] : list.map((b) => b.BranchId) }); return true; } catch (err) {
      toast(errMsg(err), 'error');
      setRows(await api.get('/branches').then((r) => r.data.filter((b) => b.IsActive)).catch(() => before));
      return false;
    } finally { setOrdering(false); }
  };
  const orderBy = async (how) => {
    const list = how === 'name' ? [...rows].sort(byName) : how === 'added' ? [...rows].sort((a, b) => a.BranchId - b.BranchId) : rows;
    setOwn(how === 'own');
    if (await saveOrder(list, how === 'name')) toast(how === 'own' ? 'Use the arrows on each branch to set your order' : 'Branch order saved');
  };
  const move = (i, by) => {
    const list = [...rows];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    setOwn(true); saveOrder(list);
  };
  const remove = async (b) => {
    if (!window.confirm(`Remove the branch "${b.BranchName}"? Patients and bookings already saved with it keep the name.`)) return;
    try {
      await api.delete(`/branches/${b.BranchId}`);
      setRows((l) => l.filter((x) => x.BranchId !== b.BranchId));
      if (form?.BranchId === b.BranchId) setForm(null);
      toast('Branch removed');
    } catch (err) { toast(errMsg(err), 'error'); }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-teal-50 text-teal-700"><MapPin size={15} /></span>
        <div className="mr-auto">
          <h4 className="text-sm font-bold text-ink-900">Branches</h4>
          <p className="text-12 text-ink-500">Every place the doctor sees patients. Staff pick one in Patient Registration and Booking</p>
        </div>
        {!form && rows?.length > 1 && (
          <label className="flex items-center gap-2 whitespace-nowrap text-12 font-medium text-ink-600">Order by
            <Select className="!w-40" disabled={ordering} value={own ? 'own' : orderOf(rows)} onChange={(e) => orderBy(e.target.value)}>
              <option value="name">Name (A–Z)</option>
              <option value="added">Date added</option>
              <option value="own">My own order</option>
            </Select>
          </label>
        )}
        {!form && <Button size="sm" icon={Plus} onClick={() => open(blank)}>Add Branch</Button>}
        {form && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-brand-50 px-3 py-1.5 text-12 text-ink-600" title="The first Patient ID given at this branch">Patient ID starts at <b className="font-mono text-brand-700">{firstId || 'CM…'}</b></span>
            <Button size="sm" variant="secondary" icon={X} onClick={() => setForm(null)}>Cancel</Button>
            <Button size="sm" type="submit" form="branch-form" icon={Save} loading={busy} disabled={!form.BranchName.trim()}>{form.BranchId ? 'Update' : 'Save Branch'}</Button>
          </div>
        )}
      </div>

      {form && (
        <form id="branch-form" onSubmit={save} className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:col-span-2 lg:grid-cols-[1.6fr_1.2fr_1fr_1fr_1fr_1.1fr]">
            <Field label="Branch Name" required className="col-span-2 sm:col-span-1"><Input autoFocus maxLength={100} placeholder="e.g. Anna Nagar" value={form.BranchName} onChange={set('BranchName')} /></Field>
            <Field label="Contact No" className="col-span-2 sm:col-span-1"><Input inputMode="tel" maxLength={50} value={form.ContactNo || ''} onChange={set('ContactNo')} /></Field>
            {/* Patient ID numbering of this branch */}
            <Field label="Start Number"><Input inputMode="numeric" maxLength={9} placeholder="e.g. 0001" value={form.PatientStartNo || ''} onChange={(e) => setForm({ ...form, PatientStartNo: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Prefix"><Input maxLength={10} placeholder="e.g. RSP" value={form.PatientPrefix || ''} onChange={setCode('PatientPrefix')} /></Field>
            <Field label="Suffix"><Input maxLength={10} placeholder="Optional" value={form.PatientSuffix || ''} onChange={setCode('PatientSuffix')} /></Field>
            <div>
              <span className="label">Financial Year</span>
              <FinYearSelect value={form.FinYear} onChange={(v) => setForm((s) => s && ({ ...s, FinYear: v }))} onRenamed={renamedYear} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex flex-1 flex-col">
              <span className="label">Address</span>
              <Textarea rows={2} maxLength={500} className="min-h-[3.25rem] flex-1 resize-none" value={form.Address || ''} onChange={set('Address')} />
            </label>
            <div>
              <label htmlFor="branch-find" className="label">Find on map</label>
              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <Input id="branch-find" placeholder="Place name or Google Maps link" value={find} onChange={(e) => setFind(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
                <Button size="sm" variant="secondary" icon={Search} loading={finding === 'find'} onClick={search}>Find</Button>
                <Button size="sm" variant="secondary" icon={LocateFixed} loading={finding === 'here'} onClick={here} title="Use this device's location" className="whitespace-nowrap">My location</Button>
              </div>
            </div>
          </div>
          <div className="flex flex-col">
            <div className="mb-0.5 flex items-center justify-between gap-2 text-12">
              <span className="label !mb-0">Location</span>
              {point ? (
                <span className="flex items-center gap-3">
                  <a href={googleMapsUrl(point)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">Open in Google Maps <ExternalLink size={11} /></a>
                  <button type="button" onClick={() => setPoint(null)} className="font-medium text-red-600 hover:underline">Remove point</button>
                </span>
              ) : <span className="text-ink-500">Click the map to place the point</span>}
            </div>
            <Suspense fallback={<div className="branch-map grid place-items-center rounded-lg bg-ink-50 text-13 text-ink-500">Loading map…</div>}>
              <MapPicker key={form.BranchId || 'new'} value={point} onChange={setPoint} className="branch-map" />
            </Suspense>
          </div>
        </form>
      )}

      {/* The list steps aside while the form is open, so the screen does not scroll. */}
      {form ? null : rows === null ? <p className="text-13 text-ink-500">Loading branches…</p>
        : rows.length === 0 ? <p className="rounded-lg border border-dashed border-ink-200 px-3 py-6 text-center text-13 text-ink-500">No branches yet. Click <b>Add Branch</b> to add each place, including the main clinic.</p>
          : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((b, i) => (
                <li key={b.BranchId} className="flex items-start gap-3 rounded-xl border border-ink-200 bg-white p-3 transition-shadow hover:shadow-sm">
                  <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-700 to-teal-600 text-white"><MapPin size={17} />
                    {rows.length > 1 && <span title="Place in the list" className="absolute -bottom-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full border border-ink-200 bg-white px-1 text-10 font-bold leading-none text-brand-700">{i + 1}</span>}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink-900" title={b.BranchName}>{b.BranchName}</p>
                    {firstPatientId(b) && <p className="truncate text-12 text-ink-500">Patient ID from <span className="font-mono font-semibold text-brand-700">{firstPatientId(b)}</span></p>}
                    {b.ContactNo && <p className="flex items-center gap-1 text-12 text-ink-600"><Phone size={11} /> {b.ContactNo}</p>}
                    {toPoint(b.Latitude, b.Longitude) && <a href={googleMapsUrl(toPoint(b.Latitude, b.Longitude))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-12 font-medium text-brand-700 hover:underline">Google Maps <ExternalLink size={11} /></a>}
                    <p className="line-clamp-2 text-12 text-ink-500" title={b.Address || undefined}>{b.Address || (b.ContactNo ? '' : 'No address added')}</p>
                  </div>
                  <div className="grid shrink-0 grid-cols-2 gap-x-1">
                    <button type="button" title="Edit" aria-label={`Edit ${b.BranchName}`} onClick={() => open(b)} className="grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-brand-50 hover:text-brand-700"><Pencil size={14} /></button>
                    <button type="button" title="Remove" aria-label={`Remove ${b.BranchName}`} onClick={() => remove(b)} className="grid h-7 w-7 place-items-center rounded-md text-ink-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                    {rows.length > 1 && (
                      <>
                        <button type="button" title="Move up" aria-label={`Move ${b.BranchName} up`} disabled={!i || ordering} onClick={() => move(i, -1)} className={ARROW}><ChevronUp size={16} /></button>
                        <button type="button" title="Move down" aria-label={`Move ${b.BranchName} down`} disabled={i === rows.length - 1 || ordering} onClick={() => move(i, 1)} className={ARROW}><ChevronDown size={16} /></button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
    </div>
  );
}
