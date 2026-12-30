// Branches: the places the doctor sees patients (Clinic Profile › Branches). A patient is registered at a
// branch and a token is booked for a branch. Delete is soft, so saved patients and bookings keep the name.
import { Router } from 'express';
import { query, h, bad, nz, withTransaction } from '../db/query.js';
import { PATIENT_NO_SCHEMA_SQL, readNumbering, listYears, addYear, renameYear, deleteYear } from '../utils/patientNo.js';

const router = Router();

export const BRANCH_SCHEMA_SQL = `
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Branch' AND xtype='U')
CREATE TABLE Branch (
    BranchId   INT IDENTITY(1,1) PRIMARY KEY,
    BranchName NVARCHAR(100) NOT NULL,
    ContactNo  NVARCHAR(50)  NULL,
    Address    NVARCHAR(500) NULL,
    IsActive   BIT NOT NULL DEFAULT 1,
    CreatedAt  DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedAt  DATETIME NULL
);
-- Map point (optional).
IF COL_LENGTH('Branch', 'Latitude') IS NULL
ALTER TABLE Branch ADD Latitude DECIMAL(9,6) NULL, Longitude DECIMAL(9,6) NULL;
-- Place in every branch list; NULL (all of them = A-Z by name) comes after the numbered ones.
IF COL_LENGTH('Branch', 'SortNo') IS NULL
ALTER TABLE Branch ADD SortNo INT NULL;
-- NULL = saved before branches were set up.
IF COL_LENGTH('Patient', 'BranchId') IS NULL
ALTER TABLE Patient ADD BranchId INT NULL CONSTRAINT FK_Patient_Branch REFERENCES Branch(BranchId);
IF COL_LENGTH('Booking', 'BranchId') IS NULL
ALTER TABLE Booking ADD BranchId INT NULL CONSTRAINT FK_Booking_Branch REFERENCES Branch(BranchId);
-- The branches a staff member works at; none = all branches.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='EmployeeBranch' AND xtype='U')
BEGIN
  CREATE TABLE EmployeeBranch (
      EmployeeId INT NOT NULL CONSTRAINT FK_EmployeeBranch_Employee REFERENCES Employee(EmployeeId),
      BranchId   INT NOT NULL CONSTRAINT FK_EmployeeBranch_Branch REFERENCES Branch(BranchId),
      CONSTRAINT PK_EmployeeBranch PRIMARY KEY (EmployeeId, BranchId)
  );
  -- An earlier version kept one branch per person in Employee.BranchId (no longer used).
  IF COL_LENGTH('Employee', 'BranchId') IS NOT NULL
    EXEC('INSERT INTO EmployeeBranch (EmployeeId, BranchId) SELECT EmployeeId, BranchId FROM Employee WHERE BranchId IS NOT NULL');
END;
${PATIENT_NO_SCHEMA_SQL}`;
let ready = null;
export const ensureBranchSchema = () => {
  ready ||= query(BRANCH_SCHEMA_SQL).catch((e) => { ready = null; throw e; });
  return ready;
};

// The BranchId to save. Needed once the clinic has branches; `keep` is the branch already on the record,
// which stays allowed even if that branch was removed since (undefined = a new record).
export async function pickBranch(value, keep) {
  await ensureBranchSchema();
  const id = value ? Number(value) : null;
  if (keep !== undefined && id === (keep ?? null)) return id;
  if (id) {
    const [b] = await query('SELECT BranchId FROM Branch WHERE BranchId=@id AND IsActive=1', { id });
    if (!b) throw bad('Branch not found');
    return id;
  }
  const [any] = await query('SELECT TOP 1 BranchId FROM Branch WHERE IsActive=1');
  if (any) throw bad('Select a branch');
  return null;
}

// Removed branches come too (IsActive false), so a record saved with one can still show its name.
router.get('/branches', h(async (req, res) => {
  await ensureBranchSchema();
  res.json(await query(`SELECT BranchId, BranchName, ContactNo, Address, Latitude, Longitude, IsActive, PatientStartNo, PatientPrefix, PatientSuffix, FinYear, SortNo FROM Branch
    ORDER BY CASE WHEN SortNo IS NULL THEN 1 ELSE 0 END, SortNo, BranchName`));
}));

// Saves the order of the branch lists. Body: { ids: [every branch in use, in order] }, or { ids: [] } for A-Z by name.
router.put('/branches/order', h(async (req, res) => {
  await ensureBranchSchema();
  if (!Array.isArray(req.body?.ids)) throw bad('Send the branches in order');
  const ids = req.body.ids.map(Number);
  await withTransaction(async (tx) => {
    const active = (await query('SELECT BranchId FROM Branch WITH (UPDLOCK, HOLDLOCK) WHERE IsActive=1', {}, tx)).map((r) => r.BranchId);
    if (ids.length && (new Set(ids).size !== ids.length || ids.length !== active.length || !active.every((id) => ids.includes(id)))) {
      throw bad('The branches were changed on another screen. Try again.', 409);
    }
    await query('UPDATE Branch SET SortNo=NULL', {}, tx);
    for (const [i, id] of ids.entries()) await query('UPDATE Branch SET SortNo=@n WHERE BranchId=@id', { n: i + 1, id }, tx);
  });
  res.json({ ok: true });
}));

router.post('/branches', h(async (req, res) => {
  await ensureBranchSchema();
  const b = req.body || {};
  const p = { id: Number(b.BranchId) || 0, n: String(b.BranchName || '').trim(), c: nz(String(b.ContactNo || '').trim()), a: nz(String(b.Address || '').trim()) };
  const has = (v) => v !== null && v !== undefined && v !== '';
  p.la = has(b.Latitude) ? Number(b.Latitude) : null;
  p.lo = has(b.Longitude) ? Number(b.Longitude) : null;
  if (!p.n) throw bad('Branch Name is required');
  if (p.n.length > 100) throw bad('Branch Name can be at most 100 letters');
  if ((p.la === null) !== (p.lo === null) || !(Math.abs(p.la) <= 90) || !(Math.abs(p.lo) <= 180)) throw bad('The map point is not valid');
  const [dup] = await query('SELECT 1 AS x FROM Branch WHERE IsActive=1 AND BranchName=@n AND BranchId<>@id', { n: p.n, id: p.id });
  if (dup) throw bad(`Branch "${p.n}" already exists`);
  Object.assign(p, await readNumbering(b, p.id));
  const cols = 'INSERTED.BranchId, INSERTED.BranchName, INSERTED.ContactNo, INSERTED.Address, INSERTED.Latitude, INSERTED.Longitude, INSERTED.IsActive, INSERTED.PatientStartNo, INSERTED.PatientPrefix, INSERTED.PatientSuffix, INSERTED.FinYear, INSERTED.SortNo';
  const [row] = p.id
    ? await query(`UPDATE Branch SET BranchName=@n, ContactNo=@c, Address=@a, Latitude=@la, Longitude=@lo, PatientStartNo=@ps, PatientPrefix=@pp, PatientSuffix=@px, FinYear=@fy, UpdatedAt=GETDATE() OUTPUT ${cols} WHERE BranchId=@id AND IsActive=1`, p)
    : await query(`INSERT INTO Branch (BranchName, ContactNo, Address, Latitude, Longitude, PatientStartNo, PatientPrefix, PatientSuffix, FinYear) OUTPUT ${cols} VALUES (@n,@c,@a,@la,@lo,@ps,@pp,@px,@fy)`, p);
  if (!row) throw bad('Branch not found', 404);
  res.json(row);
}));

router.delete('/branches/:id', h(async (req, res) => {
  await ensureBranchSchema();
  await query('UPDATE Branch SET IsActive=0, UpdatedAt=GETDATE() WHERE BranchId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

// The clinic's own years in the Financial Year box.
router.get('/fin-years', h(async (req, res) => { await ensureBranchSchema(); res.json(await listYears()); }));
router.post('/fin-years', h(async (req, res) => { await ensureBranchSchema(); res.json(await addYear(req.body?.Label)); }));
router.put('/fin-years/:id', h(async (req, res) => { await ensureBranchSchema(); res.json(await renameYear(Number(req.params.id), req.body?.Label)); }));
router.delete('/fin-years/:id', h(async (req, res) => { await ensureBranchSchema(); await deleteYear(Number(req.params.id)); res.json({ ok: true }); }));

export default router;
