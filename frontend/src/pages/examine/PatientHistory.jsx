import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, History, X } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fDate } from '../../lib/fmt';
import { Files } from '../../components/PatientFiles';
import { Button, Field, Input, PageHeader, Spinner, Table, useToast } from '../../components/ui';
import { PastVisit } from './ExamineVisit';

const ageGender = (p) => [p.Age, p.Gender].filter((v) => v !== null && v !== undefined && v !== '').join(' / ');

// One patient: every completed visit, newest first, and all uploaded documents.
function OnePatient({ id, onBack }) {
  const toast = useToast();
  const { user } = useAuth();
  const [patient, setPatient] = useState(null);
  const [visits, setVisits] = useState(null); // null = loading
  const [tab, setTab] = useState('visits');
  const [all, setAll] = useState(null); // null: only the newest is open; true / false: all opened / closed

  useEffect(() => {
    let live = true;
    Promise.all([api.get(`/patients/${id}`), api.get('/visits', { params: { patientId: id } })])
      .then(([p, v]) => { if (live) { setPatient(p.data); setVisits(v.data); } })
      .catch((e) => { if (live) { toast(errMsg(e), 'error'); onBack(); } });
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!visits) return <Spinner />;
  const first = visits[visits.length - 1];
  return (
    <div className="fit">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-base font-bold text-ink-900">Patient history</h2>
        <Button size="sm" variant="secondary" icon={ArrowLeft} onClick={onBack}>Back to list</Button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-xl border border-ink-100 bg-white px-3 py-2 shadow-card">
        <div className="min-w-0 flex-1 basis-56 text-13 leading-snug text-ink-500">
          <span className="mr-2 text-15 font-bold text-ink-900">{patient.Name}</span>
          {[patient.PatientCode, ageGender(patient), patient.MobileNo].filter(Boolean).join(' · ')}
        </div>
        <dl className="flex gap-6">
          {[['Visits', visits.length], ['First visit', first && fDate(first.VisitDate)], ['Last visit', first && fDate(visits[0].VisitDate)]].map(([k, v]) => (
            <div key={k}><dt className="text-11 text-ink-500">{k}</dt><dd className="text-13 font-semibold text-ink-900">{v ?? '—'}</dd></div>
          ))}
        </dl>
      </div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div role="tablist" aria-label="Patient history" className="flex gap-1.5">
          {[['visits', 'Visits'], ['files', 'Documents']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`rounded-full border px-3.5 py-1.5 text-13 font-semibold transition-colors ${tab === k ? 'border-transparent bg-gradient-to-b from-brand-900 to-teal-800 text-white' : 'border-ink-200 bg-white text-ink-800 hover:border-brand-300 hover:bg-brand-50'}`}>{label}</button>
          ))}
        </div>
        {tab === 'visits' && visits.length > 1 && <button type="button" onClick={() => setAll(all !== true)} className="text-13 font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">{all ? 'Close all' : 'Open all'}</button>}
      </div>
      <div className="fit-box !flex-1 overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-card">
        <div role="tabpanel" className="fit-scroll flex-1 p-3 sm:p-4">
          {tab === 'files' ? <Files id={id} /> : visits.length === 0
            ? <p className="py-10 text-center text-13 text-ink-500">{user?.role === 'Doctor' ? 'You have no completed visits with this patient yet.' : 'No completed visits for this patient yet.'}</p>
            : <ul className="space-y-2">{visits.map((v, i) => <PastVisit key={`${v.VisitId}-${all}`} v={v} startOpen={all ?? i === 0} />)}</ul>}
        </div>
      </div>
    </div>
  );
}

// Patients with at least one completed visit, latest visit first. ?patientId= opens one of them.
export default function PatientHistory() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const id = Number(params.get('patientId')) || null;

  useEffect(() => {
    if (id) return undefined;
    let live = true;
    const t = setTimeout(() => {
      api.get('/patient-history', { params: { search: search.trim() } })
        .then((r) => live && setRows(r.data))
        .catch((e) => { if (live) { setRows([]); toast(errMsg(e), 'error'); } })
        .finally(() => live && setLoading(false));
    }, search ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [search, id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (id) return <OnePatient key={id} id={id} onBack={() => setParams({})} />;

  const open = (r) => setParams({ patientId: r.PatientId });
  return (
    <div className="fit">
      <PageHeader title="Patient History" subtitle="Patients with completed visits, latest first" />
      <Table keyField="PatientId" rows={rows} loading={loading} onRowClick={open}
        empty={search.trim() ? 'No matching patient' : 'No completed visits yet. Patients show here after their visit is completed in Examine.'}
        top={(
          <div className="filter-form flex items-end gap-2">
            <Field label="Search" className="w-full sm:w-[420px]"><Input placeholder="Name, mobile or Patient ID" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
            {search && <Button variant="secondary" icon={X} onClick={() => setSearch('')}>Clear</Button>}
          </div>
        )}
        phone={(r) => (
          <button type="button" onClick={() => open(r)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink-900">{r.Name}</span>
              <span className="block truncate text-12 text-ink-500">{[r.PatientCode, r.MobileNo].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="shrink-0 text-right text-12 text-ink-500"><b className="block font-semibold text-ink-800">{fDate(r.LastVisit)}</b>{r.VisitCount} {r.VisitCount === 1 ? 'visit' : 'visits'}</span>
          </button>
        )}
        columns={[
          { label: 'Patient ID', sort: (r) => r.PatientCode, render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
          { label: 'Patient Name', sort: (r) => r.Name, render: (r) => <span className="font-medium">{r.Name}</span> },
          { label: 'Age / Gender', render: (r) => ageGender(r) || <span className="text-ink-300">—</span> },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: 'Branch', sort: (r) => r.BranchName, render: (r) => r.BranchName || <span className="text-ink-300">—</span> },
          { label: 'Visits', sort: (r) => r.VisitCount, key: 'VisitCount' },
          { label: 'Last Visit', sort: (r) => r.LastVisit, render: (r) => fDate(r.LastVisit) },
          { label: '', className: 'text-right whitespace-nowrap', render: (r) => <Button size="sm" variant="secondary" icon={History} onClick={(e) => { e.stopPropagation(); open(r); }}>View history</Button> },
        ]} />
    </div>
  );
}
