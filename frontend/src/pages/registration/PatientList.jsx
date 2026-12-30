import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ListChecks, Pencil, Paperclip, History, Save, UserPlus, X } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { canSee } from '../../lib/menu';
import { fDate } from '../../lib/fmt';
import { useBulkEdit } from '../../lib/bulkEdit';
import { Button, Field, Input, PageHeader, Table, useToast, PhoneRow } from '../../components/ui';
import PatientFiles from '../../components/PatientFiles';

export default function PatientList() {
  const nav = useNavigate();
  const toast = useToast();
  const { screens } = useAuth();
  const [q, setQ] = useState({ search: '', from: '', to: '' });
  const [found, setFound] = useState([]); // what the server sent for q
  // Each key filters what is already here at once; the server's answer follows (it sends 500 at most).
  const term = q.search.trim().toLowerCase();
  const rows = !term ? found : found.filter((r) => [r.PatientCode, r.Name, r.MobileNo].some((v) => String(v || '').toLowerCase().includes(term)));
  const [loading, setLoading] = useState(true);
  const [ticked, setTicked] = useState(new Set()); // PatientIds ticked for Bulk Edit
  const [editing, setEditing] = useState(false); // Bulk Edit is on: tick boxes show, and the ticked rows are boxes to type in
  const canEdit = canSee(screens, 'patientRegistration');
  const chosen = rows.filter((r) => ticked.has(r.PatientId));
  const bulk = useBulkEdit(chosen);
  const tick = (id) => {
    if (ticked.has(id)) bulk.drop(id); // unticked while editing: its changes go
    setTicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  };
  const allTicked = rows.length > 0 && chosen.length === rows.length;
  const tickAll = () => {
    if (allTicked && bulk.dirty.length && !window.confirm('Untick all? The changes not saved yet will be lost.')) return;
    if (allTicked) bulk.reset();
    setTicked(new Set(allTicked ? [] : rows.map((r) => r.PatientId)));
  };
  const stopEdit = () => { setEditing(false); setTicked(new Set()); bulk.reset(); };
  const cancelEdit = () => { if (!bulk.dirty.length || window.confirm('Cancel without saving the changes?')) stopEdit(); };
  const saveEdit = async () => { if (await bulk.save()) { stopEdit(); load(); } };
  // The plain value, or a box while the row is being edited.
  const cell = (k) => (r) => (editing && ticked.has(r.PatientId) ? bulk.box(r, k) : r[k]);
  const [filesFor, setFilesFor] = useState(null); // patient whose files are open

  const asked = useRef(0); // only the answer to the latest request counts
  const load = () => {
    const n = ++asked.current;
    api.get('/patients', { params: q }).then((r) => { if (n === asked.current) setFound(r.data); })
      .catch((e) => { if (n === asked.current) toast(errMsg(e), 'error'); })
      .finally(() => { if (n === asked.current) setLoading(false); });
  };
  // Asks the server again shortly after the typing stops, or a date is picked.
  useEffect(() => {
    const t = setTimeout(load, loading ? 0 : 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const actions = (r) => (
          <div className="flex justify-end gap-1">
            <span className="relative">
              <Button size="sm" variant="ghost" icon={Paperclip} title={r.FileCount ? `Files (${r.FileCount})` : 'Files'} onClick={() => setFilesFor(r)} />
              {r.FileCount > 0 && <span className="pointer-events-none absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-teal-600 px-1 text-9 font-bold leading-none text-white">{r.FileCount}</span>}
            </span>
            {canSee(screens, 'patientHistory') && <Button size="sm" variant="ghost" icon={History} title="History" onClick={() => nav(`/doctor/history?patientId=${r.PatientId}`)} />}
            {canSee(screens, 'patientRegistration') && <Button size="sm" variant="ghost" icon={Pencil} title="Edit" onClick={() => nav(`/registration/patient?id=${r.PatientId}`)} />}
          </div>);
  return (
    <div className="fit">
      <PageHeader title="Patient Directory" subtitle={`${rows.length} patient${rows.length === 1 ? '' : 's'}`}
        actions={canEdit && (editing ? (
          <>
            <Button variant="secondary" icon={X} disabled={bulk.busy} onClick={cancelEdit}>Cancel</Button>
            <Button icon={Save} loading={bulk.busy} disabled={!bulk.dirty.length} onClick={saveEdit}>Save All{bulk.dirty.length > 0 && ` (${bulk.dirty.length})`}</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" icon={ListChecks} disabled={!rows.length} onClick={() => setEditing(true)}>Bulk Edit</Button>
            <Button icon={UserPlus} onClick={() => nav('/registration/patient')}>New Patient</Button>
          </>
        ))} />
      <Table keyField="PatientId" rows={rows} loading={loading} top={editing ? (
          <div className="grid items-end gap-3 sm:grid-cols-4">
            <div className="pb-1 text-13">
              <p className="font-semibold text-brand-800">{chosen.length ? `Editing ${chosen.length} patient${chosen.length === 1 ? '' : 's'}` : 'Tick the patients to edit'}</p>
              <p className="text-12 text-ink-500">{chosen.length ? 'Type in the list, or set one value for all' : 'The top box ticks everyone'}</p>
            </div>
            {bulk.setForAll}
          </div>
        ) : <form onSubmit={(e) => { e.preventDefault(); setLoading(true); load(); }} className="filter-form grid items-end gap-3 sm:grid-cols-[1fr_160px_160px_auto]">
          <Field label="Search"><Input placeholder="Patient ID, name or mobile" value={q.search} onChange={(e) => setQ({ ...q, search: e.target.value })} /></Field>
          <Field label="Created From"><Input type="date" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value })} /></Field>
          <Field label="Created To"><Input type="date" value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value })} /></Field>
          <Button type="submit" icon={Search}>Search</Button>
        </form>} phone={editing ? undefined : (r) => (
          <PhoneRow title={r.Name} actions={actions(r)} lines={[[r.PatientCode, r.MobileNo], [r.Age && `${r.Age} yrs`, r.BranchName, fDate(r.CreatedAt)]]} />
        )} columns={[
        ...(editing ? [{
          label: 'Select', className: 'w-10',
          head: <input type="checkbox" aria-label="Tick all patients" title="Tick all" className="block h-4 w-4 cursor-pointer accent-brand-600" disabled={!rows.length}
            checked={allTicked} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }} onChange={tickAll} />,
          render: (r) => <input type="checkbox" aria-label={`Tick ${r.Name}`} className="block h-4 w-4 cursor-pointer accent-brand-600" checked={ticked.has(r.PatientId)} onChange={() => tick(r.PatientId)} />,
        }] : []),
        { label: 'Patient ID', sort: (r) => r.PatientCode, render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
        { label: 'Name', render: cell('Name'), sort: (r) => r.Name },
        { label: 'Mobile No', render: cell('MobileNo'), sort: (r) => r.MobileNo },
        { label: 'Age', render: cell('Age'), sort: (r) => r.Age },
        ...(editing ? [{ label: 'Gender', render: cell('Gender'), sort: (r) => r.Gender }] : []),
        { label: 'Branch', sort: (r) => r.BranchName, render: (r) => (editing && bulk.hasBranches && ticked.has(r.PatientId) ? bulk.box(r, 'BranchId') : r.BranchName || <span className="text-ink-300">—</span>) },
        { label: 'Referral', render: cell('Referral'), sort: (r) => r.Referral },
        { label: 'Create Date', sort: (r) => r.CreatedAt, render: (r) => fDate(r.CreatedAt) },
        // Hidden while editing, so a click there cannot lose the changes.
        ...(editing ? [] : [{ label: '', className: 'text-right whitespace-nowrap', render: actions }]),
      ]} />
      <PatientFiles patient={filesFor} onClose={() => setFilesFor(null)} canEdit={canEdit}
        onCount={(id, n) => setFound((l) => l.map((x) => (x.PatientId === id ? { ...x, FileCount: n } : x)))} />
    </div>
  );
}
