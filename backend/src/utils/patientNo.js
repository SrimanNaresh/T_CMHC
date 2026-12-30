// Patient ID numbering, set for each branch in Clinic Profile > Branches:
//   Prefix / Financial Year / Number + Suffix, e.g. RSP/26-27/0001
// The Start Number also sets how many digits are shown. With a financial year, numbering starts again when
// the year changes: an automatic year changes on 1 April, one from the clinic's own list when another is picked. A branch with no Start Number keeps the first way: CM + PatientId. An ID never changes once given.
import { query, bad } from '../db/query.js';

export const PATIENT_NO_SCHEMA_SQL = `
IF COL_LENGTH('Branch', 'PatientStartNo') IS NULL
ALTER TABLE Branch ADD PatientStartNo VARCHAR(9) NULL, PatientPrefix VARCHAR(10) NULL, PatientSuffix VARCHAR(10) NULL, FinYear VARCHAR(10) NULL;
-- Years the clinic adds to the Financial Year list; the two automatic ones are not stored.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='FinYearOption' AND xtype='U')
CREATE TABLE FinYearOption (YearId INT IDENTITY(1,1) PRIMARY KEY, Label VARCHAR(10) NOT NULL CONSTRAINT UQ_FinYearOption UNIQUE);
-- PatientCode becomes the branch's ID when there is one; every existing patient keeps the same ID.
IF COL_LENGTH('Patient', 'CustomCode') IS NULL
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRAN;
  ALTER TABLE Patient ADD CustomCode VARCHAR(40) NULL, PatientSeries VARCHAR(40) NULL, PatientNo INT NULL;
  EXEC('ALTER TABLE Patient DROP COLUMN PatientCode');
  EXEC('ALTER TABLE Patient ADD PatientCode AS (ISNULL(CustomCode, ''CM'' + RIGHT(''00000'' + CAST(PatientId AS VARCHAR(10)), 5))) PERSISTED');
  COMMIT;
END;`;

const FIN_YEARS = ['YY-YY', 'YYYY-YY']; // automatic: change by themselves on 1 April

// Text of the year in the ID. Automatic: the financial year (April to March) in India, e.g. 26-27.
// A year the clinic added is used as typed.
export function finYear(style, now = new Date()) {
  if (!FIN_YEARS.includes(style)) return style;
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  const from = m >= 4 ? y : y - 1;
  return `${style === 'YYYY-YY' ? from : String(from).slice(-2)}-${String(from + 1).slice(-2)}`;
}

// The four boxes of the branch form, checked. Left out of the request = unchanged.
export async function readNumbering(b, id) {
  if (b.PatientStartNo === undefined && id) {
    const [cur] = await query('SELECT PatientStartNo, PatientPrefix, PatientSuffix, FinYear FROM Branch WHERE BranchId=@id', { id });
    if (cur) return { ps: cur.PatientStartNo, pp: cur.PatientPrefix, px: cur.PatientSuffix, fy: cur.FinYear };
  }
  const text = (v) => String(v ?? '').trim() || null;
  const p = { ps: text(b.PatientStartNo), pp: text(b.PatientPrefix), px: text(b.PatientSuffix), fy: text(b.FinYear) };
  if (!p.ps) {
    if (p.pp || p.px || p.fy) throw bad('Enter the Start Number for the Patient ID, e.g. 0001');
    return p;
  }
  if (!/^\d{1,9}$/.test(p.ps)) throw bad('Start Number must be 1 to 9 digits');
  for (const [k, v] of [['Prefix', p.pp], ['Suffix', p.px]]) {
    if (v && !/^[A-Za-z0-9/._-]{1,10}$/.test(v)) throw bad(`${k} can have up to 10 letters, numbers and - / . _`);
  }
  if (p.fy && !FIN_YEARS.includes(p.fy)) {
    const [y] = await query('SELECT Label FROM FinYearOption WHERE Label=@y', { y: p.fy });
    if (!y) throw bad('This Financial Year is no longer in the list. Pick another.');
    p.fy = y.Label;
  }
  const mine = seriesOf({ PatientPrefix: p.pp, PatientSuffix: p.px, FinYear: p.fy });
  const same = (await numberedBranches()).find((x) => x.BranchId !== id && seriesOf(x) === mine);
  if (same) throw bad(`Branch "${same.BranchName}" already uses this Patient ID format. Use a different Prefix.`);
  return p;
}

const numberedBranches = () => query('SELECT BranchId, BranchName, PatientPrefix, PatientSuffix, FinYear FROM Branch WHERE IsActive=1 AND PatientStartNo IS NOT NULL');

// Everything before the number, e.g. RSP/26-27/
function headOf(b) {
  const head = b.PatientPrefix || '';
  if (!b.FinYear) return head;
  const sep = /[/._-]$/.exec(head)?.[0] || '/'; // a prefix that ends in - keeps using -
  return `${head && !head.endsWith(sep) ? head + sep : head}${finYear(b.FinYear)}${sep}`;
}
const seriesOf = (b) => `${headOf(b)}|${b.PatientSuffix || ''}`.toLowerCase();

/* ---------- Financial Year list ---------- */
export const listYears = () => query('SELECT YearId, Label FROM FinYearOption ORDER BY Label DESC');

function yearLabel(v) {
  const t = String(v ?? '').trim();
  if (!t) throw bad('Enter the year, e.g. 2027-28');
  if (!/^[A-Za-z0-9/._-]{1,10}$/.test(t)) throw bad('Use up to 10 letters, numbers and - / . _');
  if (FIN_YEARS.includes(t.toUpperCase())) throw bad('Enter the year, e.g. 2027-28');
  return t;
}

export async function addYear(v) {
  const l = yearLabel(v);
  const [dup] = await query('SELECT YearId, Label FROM FinYearOption WHERE Label=@l', { l });
  if (dup) return dup; // already listed: reuse it
  const [row] = await query('INSERT INTO FinYearOption (Label) OUTPUT INSERTED.YearId, INSERTED.Label VALUES (@l)', { l });
  return row;
}

// Branches using the year follow the new text. Patient IDs already given stay as they are.
export async function renameYear(id, v) {
  const l = yearLabel(v);
  const [cur] = await query('SELECT Label FROM FinYearOption WHERE YearId=@id', { id });
  if (!cur) throw bad('This year is no longer in the list', 404);
  const [dup] = await query('SELECT 1 AS x FROM FinYearOption WHERE Label=@l AND YearId<>@id', { l, id });
  if (dup) throw bad(`"${l}" is already in the list`);
  const seen = new Map();
  for (const b of await numberedBranches()) {
    const s = seriesOf(b.FinYear === cur.Label ? { ...b, FinYear: l } : b);
    if (seen.has(s)) throw bad(`"${seen.get(s)}" and "${b.BranchName}" would get the same Patient IDs. Change a Prefix first.`);
    seen.set(s, b.BranchName);
  }
  await query(`SET XACT_ABORT ON; BEGIN TRAN;
    UPDATE FinYearOption SET Label=@l WHERE YearId=@id;
    UPDATE Branch SET FinYear=@l WHERE FinYear=@old;
    COMMIT;`, { l, id, old: cur.Label });
  return { YearId: id, Label: l };
}

export async function deleteYear(id) {
  const [used] = await query('SELECT TOP 1 b.BranchName, y.Label FROM FinYearOption y JOIN Branch b ON b.FinYear=y.Label AND b.IsActive=1 WHERE y.YearId=@id', { id });
  if (used) throw bad(`Branch "${used.BranchName}" uses ${used.Label}. Pick another year for it and save, then delete this one.`);
  await query('DELETE FROM FinYearOption WHERE YearId=@id', { id });
}

// What goes before and after the number for a branch.
async function format(branchId) {
  const none = { head: null, tail: null, start: null, width: null, series: null };
  if (!branchId) return none;
  const [b] = await query('SELECT PatientStartNo, PatientPrefix, PatientSuffix, FinYear FROM Branch WHERE BranchId=@id', { id: branchId });
  if (!b?.PatientStartNo) return none;
  const head = headOf(b);
  const tail = b.PatientSuffix || '';
  return { head, tail, start: Number(b.PatientStartNo), width: b.PatientStartNo.length, series: `${head}|${tail}` };
}

// @no / @code = the next free number and ID of the series.
const NEXT_SQL = `
DECLARE @no INT, @code VARCHAR(40);
IF @series IS NOT NULL
BEGIN
  SELECT @no = MAX(PatientNo) + 1 FROM Patient WHERE PatientSeries=@series;
  IF @no IS NULL OR @no < @start SET @no = @start;
  WHILE 1=1
  BEGIN
    SET @code = @head + REPLICATE('0', @width - LEN(@no)) + CAST(@no AS VARCHAR(10)) + @tail;
    IF @code IS NULL SET @code = @head + CAST(@no AS VARCHAR(10)) + @tail;
    IF NOT EXISTS (SELECT 1 FROM Patient WHERE PatientCode=@code) BREAK;
    SET @no += 1;
  END
END;`;

// Preview for the registration form; null when the branch has no numbering of its own.
export async function nextPatientCode(branchId) {
  const [r] = await query(`${NEXT_SQL} SELECT @code AS Code;`, await format(branchId));
  return r.Code;
}

// Saves a new patient and gives the ID in one step; the lock makes two people registering at the same
// moment wait for each other, so no ID is given twice.
export async function insertPatient(p) {
  const [row] = await query(`
SET XACT_ABORT ON;
BEGIN TRAN;
DECLARE @lock INT, @id INT, @n0 INT;
EXEC @lock = sp_getapplock @Resource='PatientCode', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=15000;
IF @lock < 0 THROW 50001, 'Busy. Try again.', 1;
${NEXT_SQL}
INSERT INTO Patient (Name, MobileNo, Age, Gender, Address, Referral, BranchId, CustomCode, PatientSeries, PatientNo)
VALUES (@n,@m,@a,@g,@ad,@r,@b,@code,@series,@no);
SET @id = SCOPE_IDENTITY();
-- CM + PatientId can already be taken when a branch uses the prefix CM: move on to the next free one.
IF @code IS NULL
BEGIN
  SET @n0 = @id;
  SET @code = 'CM' + RIGHT('00000' + CAST(@n0 AS VARCHAR(10)), 5);
  WHILE EXISTS (SELECT 1 FROM Patient WHERE PatientCode=@code AND PatientId<>@id)
  BEGIN
    SET @n0 += 1;
    SET @code = 'CM' + RIGHT('00000' + CAST(@n0 AS VARCHAR(10)), 5);
  END;
  IF @n0 <> @id UPDATE Patient SET CustomCode=@code WHERE PatientId=@id;
END;
COMMIT;
SELECT * FROM Patient WHERE PatientId=@id;`, { ...p, ...await format(p.b) });
  return row;
}
