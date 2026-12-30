// Files kept with a patient: reports, prescriptions, scans, photos. The file itself is stored in the
// database. Delete is soft.
import { Router } from 'express';
import { query, h, bad } from '../db/query.js';

const router = Router();

export const PATIENT_FILE_SCHEMA_SQL = `
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='PatientFile' AND xtype='U')
CREATE TABLE PatientFile (
    FileId     INT IDENTITY(1,1) PRIMARY KEY,
    PatientId  INT NOT NULL CONSTRAINT FK_PatientFile_Patient REFERENCES Patient(PatientId),
    FileName   NVARCHAR(200) NOT NULL,
    SizeBytes  INT NOT NULL,
    Content    VARBINARY(MAX) NOT NULL,
    UploadedBy NVARCHAR(100) NULL,
    IsActive   BIT NOT NULL DEFAULT 1,
    CreatedAt  DATETIME NOT NULL DEFAULT GETDATE(),
    INDEX IX_PatientFile_Patient (PatientId)
);
-- What it is, e.g. Lab Report or Scan (optional).
IF COL_LENGTH('PatientFile', 'Category') IS NULL
ALTER TABLE PatientFile ADD Category NVARCHAR(60) NULL;`;
let ready = null;
export const ensurePatientFileSchema = () => {
  ready ||= query(PATIENT_FILE_SCHEMA_SQL).catch((e) => { ready = null; throw e; });
  return ready;
};

const MAX_MB = 10;
// The type sent back always comes from this list, never from the upload, so a file cannot run as a web page.
const TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const extOf = (name) => name.split('.').pop().toLowerCase();
const COLS = 'FileId, PatientId, FileName, SizeBytes, Category, UploadedBy, CreatedAt';

router.get('/patients/:id/files', h(async (req, res) => {
  await ensurePatientFileSchema();
  res.json(await query(`SELECT ${COLS} FROM PatientFile WHERE PatientId=@id AND IsActive=1 ORDER BY FileId DESC`, { id: Number(req.params.id) || 0 }));
}));

// Body: { FileName, Data, Category? } with Data = the file as base64.
router.post('/patients/:id/files', h(async (req, res) => {
  await ensurePatientFileSchema();
  const id = Number(req.params.id) || 0;
  const name = String(req.body?.FileName || '').replace(/[\\/\u0000-\u001f]/g, '_').trim();
  if (!name) throw bad('File name is missing');
  if (name.length > 200) throw bad('The file name is too long');
  if (!name.includes('.') || !Object.hasOwn(TYPES, extOf(name))) throw bad('Only PDF, photo (JPG, PNG, WEBP), Word and Excel files can be uploaded');
  const cat = String(req.body?.Category || '').trim() || null;
  if (cat?.length > 60) throw bad('Category can be at most 60 letters');
  const c = Buffer.from(String(req.body?.Data || ''), 'base64');
  if (!c.length) throw bad('The file is empty');
  if (c.length > MAX_MB * 1024 * 1024) throw bad(`The file is larger than ${MAX_MB} MB`);
  const [p] = await query('SELECT PatientId FROM Patient WHERE PatientId=@id AND IsActive=1', { id });
  if (!p) throw bad('Patient not found', 404);
  const out = COLS.split(', ').map((x) => `INSERTED.${x}`).join(', ');
  const [row] = await query(`INSERT INTO PatientFile (PatientId, FileName, SizeBytes, Content, Category, UploadedBy) OUTPUT ${out} VALUES (@id,@n,@s,@c,@cat,@u)`,
    { id, n: name, s: c.length, c, cat, u: req.user?.userName || null });
  res.json(row);
}));

router.get('/patient-files/:id', h(async (req, res) => {
  await ensurePatientFileSchema();
  const [f] = await query('SELECT FileName, Content FROM PatientFile WHERE FileId=@id AND IsActive=1', { id: Number(req.params.id) || 0 });
  if (!f) throw bad('File not found', 404);
  res.set({
    'Content-Type': TYPES[extOf(f.FileName)] || 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.FileName)}`,
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
  });
  res.end(f.Content);
}));

router.delete('/patient-files/:id', h(async (req, res) => {
  await ensurePatientFileSchema();
  await query('UPDATE PatientFile SET IsActive=0 WHERE FileId=@id', { id: Number(req.params.id) || 0 });
  res.json({ ok: true });
}));

export default router;
