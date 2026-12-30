// Registration: Patients, Employees (Reception / Doctor)
import { Router } from 'express';
import { query, withTransaction, h, bad, nz, num } from '../db/query.js';
import { pickBranch, ensureBranchSchema } from './branches.js';
import { insertPatient, nextPatientCode } from '../utils/patientNo.js';
import { ensurePatientFileSchema } from './patientFiles.js';

const router = Router();

/* ---------- Patients ---------- */
router.get('/patients', h(async (req, res) => {
  const { search = '', name = '', mobile = '', from, to } = req.query;
  await ensureBranchSchema();
  await ensurePatientFileSchema();
  res.json(await query(`SELECT TOP 500 p.*, b.BranchName,
      (SELECT COUNT(*) FROM PatientFile f WHERE f.PatientId=p.PatientId AND f.IsActive=1) AS FileCount
    FROM Patient p LEFT JOIN Branch b ON b.BranchId=p.BranchId
    WHERE p.IsActive=1
      AND (@s='' OR Name LIKE '%'+@s+'%' OR MobileNo LIKE '%'+@s+'%' OR PatientCode LIKE '%'+@s+'%')
      AND (@n='' OR Name LIKE '%'+@n+'%')
      AND (@m='' OR MobileNo LIKE '%'+@m+'%')
      AND (@f IS NULL OR CAST(p.CreatedAt AS DATE) >= @f)
      AND (@t IS NULL OR CAST(p.CreatedAt AS DATE) <= @t)
    ORDER BY p.PatientId DESC`,
  { s: String(search).trim(), n: String(name).trim(), m: String(mobile).trim(), f: nz(from) || null, t: nz(to) || null }));
}));

// The Patient ID the next registration will get (a preview: if two people register at the same
// moment, the second one gets the following number — the saved record always shows the real ID).
router.get('/patients/next-id', h(async (req, res) => {
  await ensureBranchSchema();
  const code = await nextPatientCode(Number(req.query.branchId) || null);
  if (code) return res.json({ PatientCode: code });
  const [r] = await query(`
    SELECT CAST(CASE WHEN last_value IS NULL THEN seed_value ELSE CAST(last_value AS BIGINT) + CAST(increment_value AS BIGINT) END AS INT) AS NextId
    FROM sys.identity_columns WHERE object_id = OBJECT_ID('Patient')`);
  const n = r?.NextId ?? 1;
  res.json({ nextId: n, PatientCode: 'CM' + String(n).padStart(5, '0') });
}));

router.get('/patients/:id', h(async (req, res) => {
  const [p] = await query('SELECT * FROM Patient WHERE PatientId=@id', { id: Number(req.params.id) });
  if (!p) throw bad('Patient not found', 404);
  res.json(p);
}));

router.post('/patients', h(async (req, res) => {
  const b = req.body || {};
  if (!b.Name?.trim()) throw bad('Name is required');
  if (b.MobileNo && !/^\d{10}$/.test(String(b.MobileNo).trim())) throw bad('Mobile No must be 10 digits');
  const p = {
    n: b.Name.trim(), m: nz(b.MobileNo?.trim?.() ?? b.MobileNo), a: b.Age === '' || b.Age == null ? null : Number(b.Age),
    g: nz(b.Gender), ad: nz(b.Address), r: nz(b.Referral),
  };
  if (b.PatientId) {
    await ensureBranchSchema();
    const [cur] = await query('SELECT BranchId FROM Patient WHERE PatientId=@id', { id: b.PatientId });
    if (!cur) throw bad('Patient not found', 404);
    // Left out of the request = unchanged.
    p.b = b.BranchId === undefined ? cur.BranchId : await pickBranch(b.BranchId, cur.BranchId);
    await query('UPDATE Patient SET Name=@n, MobileNo=@m, Age=@a, Gender=@g, Address=@ad, Referral=@r, BranchId=@b WHERE PatientId=@id',
      { ...p, id: b.PatientId });
    const [row] = await query('SELECT * FROM Patient WHERE PatientId=@id', { id: b.PatientId });
    return res.json(row);
  }
  p.b = await pickBranch(b.BranchId);
  res.json(await insertPatient(p));
}));

// Bulk Edit: { rows: [{ PatientId, ...only the fields that changed }] }. Everything is checked first,
// then all rows are saved together or none.
const BULK = {
  Name: (v) => { if (!v) throw bad('Name is required'); if (v.length > 200) throw bad('Name is too long'); return v; },
  MobileNo: (v) => { if (v && !/^\d{10}$/.test(v)) throw bad('Mobile No must be 10 digits'); return nz(v); },
  Age: (v) => { if (v && !(/^\d+$/.test(v) && Number(v) <= 120)) throw bad('Age must be 0 to 120'); return v ? Number(v) : null; },
  Gender: (v) => { if (v && !['Male', 'Female', 'Other'].includes(v)) throw bad('Gender is not valid'); return nz(v); },
  Referral: (v) => { if (v.length > 200) throw bad('Referral is too long'); return nz(v); },
  BranchId: (v) => { if (!v) throw bad('Select a branch'); return Number(v); },
};
router.post('/patients/bulk', h(async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) throw bad('Nothing to save');
  if (rows.length > 500) throw bad('Edit at most 500 patients at a time');
  await ensureBranchSchema();
  const codes = new Map((await query('SELECT PatientId, PatientCode FROM Patient WHERE IsActive=1')).map((p) => [p.PatientId, p.PatientCode]));
  const active = new Set((await query('SELECT BranchId FROM Branch WHERE IsActive=1')).map((b) => b.BranchId));
  const list = rows.map((r) => {
    const id = Number(r?.PatientId);
    if (!codes.has(id)) throw bad('A patient in the list was not found. Refresh and try again.', 404);
    const set = {};
    for (const k of Object.keys(BULK)) {
      if (r[k] === undefined) continue; // left out = unchanged
      try {
        set[k] = BULK[k](String(r[k] ?? '').trim());
        if (k === 'BranchId' && !active.has(set[k])) throw bad('Branch not found');
      } catch (e) { throw bad(`${codes.get(id)}: ${e.message}`); }
    }
    return { id, set };
  }).filter((r) => Object.keys(r.set).length);
  await withTransaction(async (tx) => {
    for (let i = 0; i < list.length; i += 100) { // 100 rows a trip: SQL Server allows 2100 values in one
      const p = {};
      const sqlText = list.slice(i, i + 100).map((r, n) => {
        p[`id${n}`] = r.id;
        const cols = Object.entries(r.set).map(([k, v]) => { p[`${k}${n}`] = v; return `${k}=@${k}${n}`; });
        return `UPDATE Patient SET ${cols.join(', ')} WHERE PatientId=@id${n};`;
      }).join('\n');
      await query(sqlText, p, tx);
    }
  });
  res.json({ ok: true, updated: list.length });
}));

router.delete('/patients/:id', h(async (req, res) => {
  await query('UPDATE Patient SET IsActive=0 WHERE PatientId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Employees ---------- */
router.get('/employees', h(async (req, res) => {
  const { type = '' } = req.query;
  await ensureBranchSchema();
  const rows = await query(`SELECT * FROM Employee WHERE IsActive=1 AND (@t='' OR EmpType=@t) ORDER BY Name`, { t: String(type) });
  const links = await query('SELECT EmployeeId, BranchId FROM EmployeeBranch');
  // BranchIds: where the person works; empty = all branches.
  res.json(rows.map((r) => ({ ...r, BranchIds: links.filter((l) => l.EmployeeId === r.EmployeeId).map((l) => l.BranchId) })));
}));

router.post('/employees', h(async (req, res) => {
  const b = req.body || {};
  if (!b.Name?.trim()) throw bad('Name is required');
  if (!['Reception', 'Doctor'].includes(b.EmpType)) throw bad('Type must be Reception or Doctor');
  await ensureBranchSchema();
  // Not sent at all (a page opened before this box existed) = the branches stay as they are.
  if (b.BranchIds !== undefined && !Array.isArray(b.BranchIds)) throw bad('Branches are not valid');
  const ids = b.BranchIds && [...new Set(b.BranchIds.map(Number))];
  const p = { n: b.Name.trim(), m: nz(b.MobileNo), t: b.EmpType, a: nz(b.Address) };
  await withTransaction(async (tx) => {
    let id = Number(b.EmployeeId) || 0;
    const [row] = id
      ? await query('UPDATE Employee SET Name=@n, MobileNo=@m, EmpType=@t, Address=@a OUTPUT INSERTED.EmployeeId WHERE EmployeeId=@id', { ...p, id }, tx)
      : await query('INSERT INTO Employee (Name, MobileNo, EmpType, Address) OUTPUT INSERTED.EmployeeId VALUES (@n,@m,@t,@a)', p, tx);
    if (!row) throw bad('Employee not found', 404);
    if (!ids) return;
    id = row.EmployeeId;
    // A branch removed since may stay on the person who already has it.
    const allowed = (await query(`SELECT BranchId FROM Branch WHERE IsActive=1
      UNION SELECT BranchId FROM EmployeeBranch WHERE EmployeeId=@id`, { id }, tx)).map((r) => r.BranchId);
    if (!ids.every((x) => allowed.includes(x))) throw bad('Branch not found');
    await query('DELETE FROM EmployeeBranch WHERE EmployeeId=@id', { id }, tx);
    for (const br of ids) await query('INSERT INTO EmployeeBranch (EmployeeId, BranchId) VALUES (@id,@br)', { id, br }, tx);
  });
  res.json({ ok: true });
}));

router.delete('/employees/:id', h(async (req, res) => {
  await query('UPDATE Employee SET IsActive=0 WHERE EmployeeId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

export default router;
