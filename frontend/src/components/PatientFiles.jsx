import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Eye, FileSpreadsheet, FileText, Image as ImageIcon, Trash2, UploadCloud, X } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { fDate, isoDate } from '../lib/fmt';
import { Button, Field, Input, Modal, Select, Spinner, useToast } from './ui';

const MAX_MB = 10;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx';
// Attachment types of the Lab Reports & Scans part of Vital signs.
const LAB_TYPES = { Photo: '.jpg,.jpeg,.png,.webp', PDF: '.pdf' };
const CATEGORIES = ['Lab Report', 'Scan', 'X-Ray', 'ECG', 'Prescription'];
const ext = (n) => n.split('.').pop().toLowerCase();
const isImage = (n) => ['jpg', 'jpeg', 'png', 'webp'].includes(ext(n));
const canView = (n) => isImage(n) || ext(n) === 'pdf';
const iconOf = (n) => (isImage(n) ? ImageIcon : ['xls', 'xlsx'].includes(ext(n)) ? FileSpreadsheet : FileText);
const sizeOf = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const toBase64 = (file) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] || '');
  r.onerror = () => fail(new Error('This file could not be read'));
  r.readAsDataURL(file);
});

// A patient's files (reports, prescriptions, scans, photos). canEdit = may upload and remove.
export default function PatientFiles({ patient, onClose, onCount, canEdit }) {
  return (
    <Modal open={!!patient} title={patient ? `Files · ${patient.Name} (${patient.PatientCode})` : ''} onClose={onClose}>
      {patient && <Files key={patient.PatientId} id={patient.PatientId} onCount={onCount} canEdit={canEdit} />}
    </Modal>
  );
}

// lab: upload with an attachment type and a category (Vital signs) instead of the drop box.
// day (YYYY-MM-DD): only the files uploaded on that day.
export function Files({ id, onCount, canEdit, lab, day }) {
  const toast = useToast();
  const [rows, setRows] = useState(null); // null = loading
  const [busy, setBusy] = useState(''); // name of the file being uploaded
  const [over, setOver] = useState(false);
  const [viewing, setViewing] = useState(null); // { file, url }, url '' while it loads
  const [type, setType] = useState('');
  const [category, setCategory] = useState('');
  const accept = lab ? LAB_TYPES[type] || '' : ACCEPT;
  const pick = useRef(null);

  const load = () => api.get(`/patients/${id}/files`).then((r) => { setRows(day ? r.data.filter((f) => isoDate(f.CreatedAt) === day) : r.data); onCount?.(id, r.data.length); });
  useEffect(() => { load().catch((e) => { setRows([]); toast(errMsg(e), 'error'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (list) => {
    const files = [...list];
    if (!files.length || busy) return;
    let done = 0;
    for (const f of files) {
      if (!accept.split(',').includes(`.${ext(f.name)}`)) { toast(`${f.name}: ${lab ? `this is not a ${type} file` : 'only PDF, photo, Word and Excel files can be uploaded'}`, 'error'); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { toast(`${f.name} is larger than ${MAX_MB} MB`, 'error'); continue; }
      setBusy(f.name);
      try { await api.post(`/patients/${id}/files`, { FileName: f.name, Data: await toBase64(f), Category: lab ? category.trim() : undefined }); done += 1; } catch (e) { toast(`${f.name}: ${errMsg(e)}`, 'error'); }
    }
    setBusy('');
    if (done) { toast(done === 1 ? 'File uploaded' : `${done} files uploaded`); load().catch((e) => toast(errMsg(e), 'error')); }
  };

  const fetchUrl = async (f) => URL.createObjectURL((await api.get(`/patient-files/${f.FileId}`, { responseType: 'blob' })).data);
  const view = async (f) => {
    // Most phone browsers cannot show a PDF inside a page: there it opens in its own tab
    // (opened now, or the browser blocks it as a pop-up).
    if (!isImage(f.FileName) && navigator.pdfViewerEnabled === false) {
      const w = window.open('', '_blank');
      try {
        const url = await fetchUrl(f);
        if (w) w.location = url; else toast('Allow pop-ups for this site to view files', 'error');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch { w?.close(); toast('The file could not be opened', 'error'); }
      return;
    }
    setViewing({ file: f, url: '' });
    try {
      const url = await fetchUrl(f);
      setViewing((v) => { if (v?.file === f) return { file: f, url }; URL.revokeObjectURL(url); return v; });
    } catch { setViewing(null); toast('The file could not be opened', 'error'); }
  };
  const download = async (f) => {
    try {
      const url = await fetchUrl(f);
      const a = document.createElement('a');
      a.href = url; a.download = f.FileName; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { toast('The file could not be downloaded', 'error'); }
  };
  const remove = async (f) => {
    if (!window.confirm(`Remove "${f.FileName}" from this patient?`)) return;
    try { await api.delete(`/patient-files/${f.FileId}`); toast('File removed'); await load(); } catch (e) { toast(errMsg(e), 'error'); }
  };

  return (
    <>
      {canEdit && lab && (
        <div className="border-b border-ink-100 pb-2">
          <div className="grid items-end gap-x-4 gap-y-2 sm:grid-cols-[220px_minmax(0,300px)_auto] sm:justify-start">
            <Field label="Attachment Type" required>
              <Select value={type} onChange={(e) => setType(e.target.value)}><option value="">Select type</option>{Object.keys(LAB_TYPES).map((t) => <option key={t}>{t}</option>)}</Select>
            </Field>
            <Field label="Category">
              <Input list="file-categories" maxLength={60} placeholder="e.g. Lab Report, Scan" value={category} onChange={(e) => setCategory(e.target.value)} />
              <datalist id="file-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Button icon={UploadCloud} loading={!!busy} disabled={!type} onClick={() => pick.current.click()}>Upload</Button>
          </div>
          <p className="mt-1 text-12 text-ink-500">Photo: JPG, PNG or WEBP · PDF · up to {MAX_MB} MB each. Files are saved right away.</p>
        </div>
      )}
      {canEdit && !lab && (
        <button type="button" disabled={!!busy} onClick={() => pick.current.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
          className={`flex w-full items-center gap-3 rounded-xl border-2 border-dashed px-4 py-3 text-left transition-colors ${over ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-ink-50/50 hover:border-brand-400 hover:bg-brand-50/50'}`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-700 to-teal-700 text-white"><UploadCloud size={20} /></span>
          <span className="min-w-0">
            <span className="block truncate text-14 font-semibold text-ink-800">{busy ? `Uploading ${busy}…` : 'Upload files'}</span>
            <span className="block text-12 text-ink-500">Click to choose or drop files here. PDF, photo, Word or Excel, up to {MAX_MB} MB each</span>
          </span>
        </button>
      )}
      <input ref={pick} type="file" multiple accept={accept} className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
      {rows === null ? <Spinner /> : rows.length === 0 ? <p className={`text-center text-13 text-ink-500 ${lab ? 'pt-3' : 'py-6'}`}>{lab ? 'No documents uploaded yet.' : 'No files for this patient yet'}</p> : (
        <ul className={`divide-y divide-ink-100 ${lab ? '' : `max-h-[45vh] overflow-y-auto ${canEdit ? 'mt-3' : ''}`}`}>
          {rows.map((f) => {
            const Icon = iconOf(f.FileName);
            return (
              <li key={f.FileId} className="flex items-center gap-3 py-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-700"><Icon size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-14 font-medium text-ink-800" title={f.FileName}>{f.FileName}</p>
                  <p className="text-12 text-ink-500">{[f.Category, sizeOf(f.SizeBytes), fDate(f.CreatedAt), f.UploadedBy].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  {canView(f.FileName) && <Button size="sm" variant="ghost" icon={Eye} title="View" onClick={() => view(f)} />}
                  <Button size="sm" variant="ghost" icon={Download} title="Download" onClick={() => download(f)} />
                  {canEdit && <Button size="sm" variant="ghost" icon={Trash2} title="Remove" onClick={() => remove(f)} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {viewing && <Viewer {...viewing} onDownload={() => download(viewing.file)} onClose={() => setViewing(null)} />}
    </>
  );
}

// Shows one PDF or photo over the whole app screen.
function Viewer({ file, url, onDownload, onClose }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={file.FileName} className="no-print fixed inset-0 z-[60] flex flex-col bg-ink-900/70 p-2 backdrop-blur-sm sm:p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-elevated">
        <div className="flex items-center gap-2 border-b border-ink-100 px-3 py-2 sm:px-4">
          <p className="min-w-0 flex-1 truncate text-14 font-semibold text-ink-800" title={file.FileName}>{file.FileName}</p>
          <Button size="sm" variant="secondary" icon={Download} onClick={onDownload}>Download</Button>
          <Button size="sm" variant="secondary" icon={X} onClick={onClose}>Close</Button>
        </div>
        <div className="grid min-h-0 flex-1 place-items-center bg-ink-100">
          {!url ? <Spinner label="Opening..." /> : isImage(file.FileName)
            ? <div className="flex h-full min-h-0 w-full items-center justify-center p-2"><img src={url} alt={file.FileName} className="max-h-full max-w-full object-contain" /></div>
            : <iframe src={`${url}#navpanes=0&view=FitH`} title={file.FileName} className="h-full w-full border-0" />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
