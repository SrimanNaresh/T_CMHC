// Booking / Walk-in, Examine, Treatment master, Patient History, Billing, Dashboard
import { Router } from 'express';
import { query, h, bad, nz, num, withTransaction } from '../db/query.js';
import { docOf, MINE, BILL_SEEN } from '../middleware/scope.js';
import { loadBill } from '../services/billPdf.js';
import { ensureAssessmentSchema } from './assessmentOptions.js';
import { sendTemplateToPatient } from './whatsapp.js';
import { ensureBranchSchema, pickBranch } from './branches.js';
import { ensureVitalSchema, VITAL_FIELDS } from './vitals.js';

const router = Router();

const BOOKING_SELECT = `
  SELECT b.*, p.PatientCode, p.Name AS PatientName, p.MobileNo, p.Age, p.Gender,
         e.Name AS DoctorName, e.DoctorFee,
         br.BranchName, br.ContactNo AS BranchContactNo, br.Address AS BranchAddress
  FROM Booking b
  JOIN Patient p ON p.PatientId = b.PatientId
  LEFT JOIN Employee e ON e.EmployeeId = b.DoctorId
  LEFT JOIN Branch br ON br.BranchId = b.BranchId`;

/* ---------- Booking / Walk-in ---------- */
router.get('/bookings', h(async (req, res) => {
  const { from, to, status = '', search = '' } = req.query;
  await ensureBranchSchema();
  await ensureVitalSchema();
  await ensureDraftSchema();
  // HasVitals: the Examine list shows a patient once the vital signs are entered.
  res.json(await query(`${BOOKING_SELECT.replace('SELECT', 'SELECT CASE WHEN EXISTS (SELECT 1 FROM VitalSign vs WHERE vs.BookingId = b.BookingId) THEN 1 ELSE 0 END AS HasVitals, CASE WHEN EXISTS (SELECT 1 FROM VisitDraft vd WHERE vd.BookingId = b.BookingId) THEN 1 ELSE 0 END AS HasDraft,')}
    WHERE ${MINE('b')} AND (@f IS NULL OR CAST(b.ConfirmTime AS DATE) >= @f)
      AND (@t IS NULL OR CAST(b.ConfirmTime AS DATE) <= @t)
      AND (@st='' OR b.Status=@st)
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%')
    ORDER BY b.ConfirmTime DESC`,
  { f: nz(from) || null, t: nz(to) || null, st: String(status), s: String(search).trim(), doc: docOf(req) }));
}));

router.post('/bookings', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  // Times are clinic wall-clock (IST) values, same as GETDATE() on the SQL server.
  // "YYYY-MM-DDTHH:mm" from the browser is passed through as text, never via a JS Date (that would shift it to UTC).
  const when = b.ConfirmTime ? String(b.ConfirmTime).replace('T', ' ') : null;
  if (when && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(when)) throw bad('Invalid confirm time');
  const dup = await query(`SELECT BookingId FROM Booking WHERE PatientId=@p AND Status='Confirmed'
      AND CAST(ConfirmTime AS DATE) = CAST(ISNULL(CAST(@w AS DATETIME), GETDATE()) AS DATE)`, { p: Number(b.PatientId), w: when });
  if (dup.length) throw bad('This patient is already confirmed for that day');
  await ensureCheckIn();
  // Confirmed at the desk: the patient is here, so a visit for today counts as checked in now and gets its token.
  const row = await withTransaction(async (tx) => {
    const next = await nextVisitToken(tx);
    const isToday = !when || when.slice(0, 10) === next.date;
    const [r] = await query(`INSERT INTO Booking (PatientId, DoctorId, BookingType, ConfirmTime, Notes, CreatedBy, CheckInTime, VisitTokenNo)
      OUTPUT INSERTED.BookingId, INSERTED.VisitTokenNo VALUES (@p, @d, @bt, ISNULL(CAST(@w AS DATETIME), GETDATE()), @n, @u,
        CASE WHEN @tn IS NOT NULL THEN GETDATE() END, @tn)`, {
      p: Number(b.PatientId), d: docOf(req) || (b.DoctorId ? Number(b.DoctorId) : null), bt: b.BookingType || 'Walk-in',
      w: when, n: nz(b.Notes), u: req.user.userName, tn: isToday ? next.tokenNo : null,
    }, tx);
    return r;
  });
  // WhatsApp message to the patient (default template unless another was picked); the visit is saved either way.
  const whatsapp = b.SendWhatsApp ? await sendTemplateToPatient(b.PatientId, b.TemplateId, row.BookingId) : null;
  res.json({ ...row, whatsapp });
}));

/* ---------- Patient Check-in: appointments of a day, and "Confirm" = the patient has arrived ---------- */
// Booking.CheckInTime: when the patient arrived (NULL = not yet). Status (Confirmed → Examined → Billed) is unchanged.
let checkInReady = null;
export const ensureCheckIn = () => {
  checkInReady ||= query(`
    IF COL_LENGTH('Booking', 'CheckInTime') IS NULL ALTER TABLE Booking ADD CheckInTime DATETIME NULL;
    IF COL_LENGTH('Booking', 'VisitType') IS NULL ALTER TABLE Booking ADD VisitType NVARCHAR(20) NULL;
    IF COL_LENGTH('Booking', 'DoctorTokenNo') IS NULL ALTER TABLE Booking ADD DoctorTokenNo INT NULL;
    IF COL_LENGTH('Booking', 'VisitTokenNo') IS NULL
    BEGIN
      ALTER TABLE Booking ADD VisitTokenNo INT NULL;
      -- Visits confirmed before this column existed: numbered in arrival order too.
      EXEC('WITH x AS (SELECT VisitTokenNo, ROW_NUMBER() OVER (PARTITION BY CAST(CheckInTime AS DATE) ORDER BY CheckInTime, BookingId) AS n
                       FROM Booking WHERE CheckInTime IS NOT NULL) UPDATE x SET VisitTokenNo = n');
    END`)
    .catch((e) => { checkInReady = null; throw e; });
  return checkInReady;
};

// A booked token has two numbers: TokenNo is unique in the day and finds the token in the schedule; DoctorTokenNo is
// the one people see, 1, 2, 3… for each doctor. Empty on bookings made before it existed: those show TokenNo.
const seenNo = (b) => b.DoctorTokenNo ?? b.TokenNo;

// Two numbers on a visit: the token booked in advance (B-Token, tied to a time), and VisitTokenNo = given to
// every patient on Confirm, 1, 2, 3… in arrival order each day. A cancelled visit's number is not given again.
// Locks the day's numbers, so call it inside a transaction. Returns { date, tokenNo } for today.
async function nextVisitToken(tx) {
  const [r] = await query(`SELECT CONVERT(CHAR(10), GETDATE(), 23) AS Dt, ISNULL(MAX(VisitTokenNo), 0) + 1 AS N
    FROM Booking WITH (UPDLOCK, HOLDLOCK) WHERE CAST(CheckInTime AS DATE) = CAST(GETDATE() AS DATE)`, {}, tx);
  return { date: r.Dt, tokenNo: r.N };
}

// Patients with their appointment on `date` (or, when searching, the next one on or after it).
// No name / mobile: only patients who have an appointment that day. With name / mobile: every matching patient.
router.get('/checkin', h(async (req, res) => {
  await ensureVitalSchema(); // includes ensureCheckIn
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
  const n = String(req.query.name || '').trim(); const m = String(req.query.mobile || '').trim();
  const searching = !!(n || m);
  res.json(await query(`
    SELECT TOP 500 p.*, a.BookingId, a.ConfirmTime AS ApptTime, a.TokenNo, a.DoctorTokenNo, ISNULL(a.VisitType, 'Clinic') AS VisitType,
           a.VisitTokenNo, a.BookingType, a.Status AS BookingStatus, a.CheckInTime, vs.VitalId, e.Name AS DoctorName,
           -- New patient: has not come to the clinic before this visit (missed and cancelled appointments don't count).
           CASE WHEN EXISTS (SELECT 1 FROM Booking o WHERE o.PatientId = p.PatientId AND o.BookingId <> ISNULL(a.BookingId, 0)
                               AND o.Status <> 'Cancelled' AND (o.CheckInTime IS NOT NULL OR o.Status <> 'Confirmed')
                               AND o.ConfirmTime < ISNULL(a.ConfirmTime, '99991231')) THEN 0 ELSE 1 END AS IsNewPatient
    FROM Patient p
    OUTER APPLY (SELECT TOP 1 b.* FROM Booking b
                 WHERE b.PatientId = p.PatientId AND b.Status <> 'Cancelled' AND ${MINE('b')}
                   AND CAST(b.ConfirmTime AS DATE) >= ISNULL(CAST(@d AS DATE), CAST(GETDATE() AS DATE))
                   AND (@srch = 1 OR CAST(b.ConfirmTime AS DATE) = ISNULL(CAST(@d AS DATE), CAST(GETDATE() AS DATE)))
                 ORDER BY b.ConfirmTime) a
    LEFT JOIN Employee e ON e.EmployeeId = a.DoctorId
    LEFT JOIN VitalSign vs ON vs.BookingId = a.BookingId
    WHERE p.IsActive = 1
      AND (@srch = 1 OR a.BookingId IS NOT NULL)
      AND (@n = '' OR p.Name LIKE '%'+@n+'%')
      AND (@m = '' OR p.MobileNo LIKE '%'+@m+'%')
    ORDER BY CASE WHEN a.BookingId IS NULL THEN 1 ELSE 0 END, a.ConfirmTime, p.PatientId DESC`,
  { d: date, n, m, srch: searching ? 1 : 0, doc: docOf(req) }));
}));

// Confirm: marks today's appointment as arrived (checked in) and gives the visit its token.
router.put('/bookings/:id/checkin', h(async (req, res) => {
  await ensureCheckIn();
  const id = Number(req.params.id);
  const [bk] = await query(`SELECT PatientId, Status, CheckInTime, CASE WHEN CAST(ConfirmTime AS DATE) = CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS IsToday
    FROM Booking WHERE BookingId=@id`, { id });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status === 'Cancelled') throw bad('This appointment was cancelled');
  if (bk.CheckInTime) throw bad('Already confirmed');
  if (!bk.IsToday) throw bad("Only today's appointments can be confirmed");
  const row = await withTransaction(async (tx) => {
    const { tokenNo } = await nextVisitToken(tx);
    const [r] = await query(`UPDATE Booking SET CheckInTime=GETDATE(), VisitTokenNo=@tn
      OUTPUT INSERTED.CheckInTime, INSERTED.VisitTokenNo WHERE BookingId=@id AND CheckInTime IS NULL`, { id, tn: tokenNo }, tx);
    if (!r) throw bad('Already confirmed'); // another desk was faster
    return r;
  });
  const whatsapp = req.body?.SendWhatsApp ? await sendTemplateToPatient(bk.PatientId, req.body.TemplateId, id) : null;
  res.json({ ...row, whatsapp });
}));

router.put('/bookings/:id/cancel', h(async (req, res) => {
  const [bk] = await query('SELECT Status FROM Booking WHERE BookingId=@id', { id: Number(req.params.id) });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status !== 'Confirmed') throw bad(`Cannot cancel a booking that is already ${bk.Status}`);
  await ensureVitalSchema();
  const [taken] = await query('SELECT VitalId FROM VitalSign WHERE BookingId=@id', { id: Number(req.params.id) });
  if (taken) throw bad('Vital signs are already entered for this visit, so it can no longer be cancelled');
  await query(`UPDATE Booking SET Status='Cancelled' WHERE BookingId=@id`, { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Token generation ---------- */
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toHm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// Token times for one doctor: From..To in steps of TokenMinutes, skipping any token that overlaps the break.
function tokenSlots(doc) {
  const step = Number(doc.TokenMinutes) || 15;
  const from = toMin(doc.FromTime); const to = toMin(doc.ToTime);
  const bf = toMin(doc.BreakFrom); const bt = toMin(doc.BreakTo);
  const out = [];
  if (from == null || to == null) return out;
  for (let t = from; t + step <= to;) {
    // A token that would run into the break moves to the end of the break.
    if (bf != null && bt != null && t < bt && t + step > bf) { t = bt; continue; }
    out.push({ TokenNo: out.length + 1, Time: toHm(t) });
    t += step;
  }
  return out;
}

// Per-day token timing: one TokenDaySchedule row per working day. Created on first use; the
// first time, it is filled from the old single TokenSchedule row (same timing for each of its days).
const DAY_SCHEDULE_SQL = `
IF OBJECT_ID('TokenDaySchedule', 'U') IS NULL
BEGIN
  CREATE TABLE TokenDaySchedule (
    DayName      NVARCHAR(3)  NOT NULL,
    VisitType    NVARCHAR(20) NOT NULL DEFAULT 'Clinic',
    Session      NVARCHAR(10) NOT NULL DEFAULT '',
    FromTime     NVARCHAR(10) NOT NULL,
    ToTime       NVARCHAR(10) NOT NULL,
    BreakFrom    NVARCHAR(10) NULL,
    BreakTo      NVARCHAR(10) NULL,
    TokenMinutes INT NOT NULL DEFAULT 15,
    UpdatedAt    DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType, Session)
  );
  SELECT 1 AS Created;
END
ELSE SELECT 0 AS Created;`;
// Upgrades a TokenDaySchedule made before Clinic / Home Visit (one row per day, all Clinic),
// and gives Booking its VisitType column. Dynamic SQL, so the batch compiles before the columns exist.
const VISIT_TYPE_SQL = `
IF COL_LENGTH('TokenDaySchedule', 'VisitType') IS NULL
BEGIN
  ALTER TABLE TokenDaySchedule ADD VisitType NVARCHAR(20) NOT NULL CONSTRAINT DF_TokenDaySchedule_VisitType DEFAULT 'Clinic';
  DECLARE @pk sysname = (SELECT name FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID('TokenDaySchedule') AND type = 'PK');
  IF @pk IS NOT NULL EXEC('ALTER TABLE TokenDaySchedule DROP CONSTRAINT ' + @pk);
  EXEC('ALTER TABLE TokenDaySchedule ADD CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType)');
END
IF COL_LENGTH('Booking', 'VisitType') IS NULL
  ALTER TABLE Booking ADD VisitType NVARCHAR(20) NULL;`;
// Adds Session (Clinic: Morning | Evening; Home Visit: ''). Clinic timings saved before it become Morning.
const SESSION_SQL = `
IF COL_LENGTH('TokenDaySchedule', 'Session') IS NULL
BEGIN
  ALTER TABLE TokenDaySchedule ADD Session NVARCHAR(10) NOT NULL CONSTRAINT DF_TokenDaySchedule_Session DEFAULT '';
  EXEC('UPDATE TokenDaySchedule SET Session = ''Morning'' WHERE VisitType = ''Clinic''');
  DECLARE @pk2 sysname = (SELECT name FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID('TokenDaySchedule') AND type = 'PK');
  IF @pk2 IS NOT NULL EXEC('ALTER TABLE TokenDaySchedule DROP CONSTRAINT ' + @pk2);
  EXEC('ALTER TABLE TokenDaySchedule ADD CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType, Session)');
END`;
// The branch the doctor sits at in that session (NULL = any branch).
const SESSION_BRANCH_SQL = `
IF COL_LENGTH('TokenDaySchedule', 'BranchId') IS NULL
ALTER TABLE TokenDaySchedule ADD BranchId INT NULL CONSTRAINT FK_TokenDaySchedule_Branch REFERENCES Branch(BranchId);
-- The doctor of the session; NULL = any doctor.
IF COL_LENGTH('TokenDaySchedule', 'DoctorId') IS NULL
ALTER TABLE TokenDaySchedule ADD DoctorId INT NULL CONSTRAINT FK_TokenDaySchedule_Doctor REFERENCES Employee(EmployeeId);
-- More doctors in the same session, each with their own timing (Seq 2, 3, ...). The first one is in TokenDaySchedule.
IF OBJECT_ID('TokenDayDoctor', 'U') IS NULL
CREATE TABLE TokenDayDoctor (
    DayName      NVARCHAR(3)   NOT NULL,
    VisitType    NVARCHAR(20)  NOT NULL,
    Session      NVARCHAR(10)  NOT NULL,
    Seq          INT           NOT NULL,
    FromTime     NVARCHAR(10)  NOT NULL,
    ToTime       NVARCHAR(10)  NOT NULL,
    BreakFrom    NVARCHAR(10)  NULL,
    BreakTo      NVARCHAR(10)  NULL,
    TokenMinutes INT           NOT NULL,
    BranchId     INT NULL CONSTRAINT FK_TokenDayDoctor_Branch REFERENCES Branch(BranchId),
    DoctorId     INT NULL CONSTRAINT FK_TokenDayDoctor_Doctor REFERENCES Employee(EmployeeId),
    CONSTRAINT PK_TokenDayDoctor PRIMARY KEY (DayName, VisitType, Session, Seq)
);`;
async function createDaySchedule() {
  const [r] = await query(DAY_SCHEDULE_SQL);
  if (r?.Created) {
    const [old] = await query(`IF OBJECT_ID('TokenSchedule', 'U') IS NOT NULL
      EXEC('SELECT WorkDays, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes FROM TokenSchedule WHERE Id = 1')`);
    for (const d of (old?.WorkDays || '').split(',').filter(Boolean)) {
      await query(`INSERT INTO TokenDaySchedule (DayName, VisitType, Session, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes)
        VALUES (@d,'Clinic','Morning',@f,@t,@bf,@bt,@m)`, { d, f: old.FromTime, t: old.ToTime, bf: old.BreakFrom, bt: old.BreakTo, m: old.TokenMinutes });
    }
  }
  await query(VISIT_TYPE_SQL);
  await query(SESSION_SQL);
  await ensureBranchSchema();
  await query(SESSION_BRANCH_SQL);
}
let dayScheduleReady = null;
const ensureDaySchedule = () => {
  dayScheduleReady ||= createDaySchedule().catch((e) => { dayScheduleReady = null; throw e; });
  return dayScheduleReady;
};

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VISIT_TYPES = ['Clinic'];
// The sessions each visit type has in a day, in token order.
const SESSIONS = { Clinic: ['Morning', 'Evening'] };
const sessionOrder = (r) => SESSIONS[r.VisitType]?.indexOf(r.Session) ?? 0;
async function loadDaySchedules() {
  await ensureDaySchedule();
  await ensureCheckIn(); // Booking.DoctorTokenNo
  // A session whose branch was removed since is open for any branch again; one whose doctor was removed, or no
  // longer works at that branch, is open for any doctor again.
  const rows = await query(`SELECT t.DayName, t.VisitType, t.Session, t.Seq, t.FromTime, t.ToTime, t.BreakFrom, t.BreakTo, t.TokenMinutes, br.BranchId, br.BranchName,
      e.EmployeeId AS DoctorId, e.Name AS DoctorName
    FROM (SELECT DayName, VisitType, Session, 1 AS Seq, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes, BranchId, DoctorId FROM TokenDaySchedule
      UNION ALL
      SELECT DayName, VisitType, Session, Seq, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes, BranchId, DoctorId FROM TokenDayDoctor) t
    LEFT JOIN Branch br ON br.BranchId=t.BranchId AND br.IsActive=1
    LEFT JOIN Employee e ON e.EmployeeId=t.DoctorId AND e.IsActive=1 AND e.EmpType='Doctor'
      AND (br.BranchId IS NULL OR NOT EXISTS (SELECT 1 FROM EmployeeBranch x WHERE x.EmployeeId=e.EmployeeId)
        OR EXISTS (SELECT 1 FROM EmployeeBranch x WHERE x.EmployeeId=e.EmployeeId AND x.BranchId=br.BranchId))`);
  return rows.sort((x, y) => WEEK.indexOf(x.DayName) - WEEK.indexOf(y.DayName)
    || VISIT_TYPES.indexOf(x.VisitType) - VISIT_TYPES.indexOf(y.VisitType) || x.Seq - y.Seq || sessionOrder(x) - sessionOrder(y));
}
// One visit type's tokens on one weekday, numbered on from 1: the first doctor's Morning and Evening, then the second
// doctor's, and so on, so a doctor added to a session does not change the numbers already given to patients.
// No: the number people see. Each doctor's tokens of the day start at 1 and run on in time order.
function daySlots(all, day, vt) {
  const out = [];
  const rows = all.filter((x) => x.DayName === day && x.VisitType === vt);
  for (const r of rows) {
    for (const s of tokenSlots(r)) out.push({ Seq: r.Seq, TokenNo: out.length + 1, Time: s.Time, Session: r.Session, BranchId: r.BranchId, BranchName: r.BranchName, DoctorId: r.DoctorId, DoctorName: r.DoctorName });
  }
  const last = {};
  for (const s of [...out].sort((x, y) => x.Time.localeCompare(y.Time))) s.No = last[s.DoctorId || 0] = (last[s.DoctorId || 0] || 0) + 1;
  return out;
}
// The schedule's slot of one token on a date ('YYYY-MM-DD'), if the timing still has it.
const slotOn = (all, date, vt, tokenNo) => daySlots(all, DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()], vt).find((s) => s.TokenNo === tokenNo);
// "Dr Kumar's token 3", for messages.
const slotName = (vt, s) => `${s.DoctorName ? `${s.DoctorName}'s` : vt} token ${s.No}`;
const visitType = (v) => { const t = v || 'Clinic'; if (!VISIT_TYPES.includes(t)) throw bad('Visit type must be Clinic'); return t; };

function checkDay(b) {
  const day = String(b.DayName || '');
  if (!WEEK.includes(day)) throw bad('Unknown day');
  const vt = visitType(b.VisitType);
  const session = String(b.Session || '');
  if (!SESSIONS[vt].includes(session)) throw bad(`${vt} session must be ${SESSIONS[vt].filter(Boolean).join(' or ') || 'empty'}`);
  const who = [day, vt, session].filter(Boolean).join(' ');
  if (!b.FromTime || !b.ToTime) throw bad(`${who}: enter From Time and To Time`);
  const from = toMin(b.FromTime); const to = toMin(b.ToTime);
  if (from == null || to == null || from >= to) throw bad(`${who}: To Time must be after From Time`);
  const bf = toMin(b.BreakFrom); const bt = toMin(b.BreakTo);
  if ((bf == null) !== (bt == null)) throw bad(`${who}: enter both Break From and Break To, or neither`);
  if (bf != null && (bf >= bt || bf < from || bt > to)) throw bad(`${who}: the break must be inside From and To time, and Break To after Break From`);
  const m = Number(b.TokenMinutes);
  if (!Number.isInteger(m) || m < 5 || m > 240) throw bad(`${who}: minutes per token must be between 5 and 240`);
  const p = { d: day, v: vt, s: session, f: toHm(from), t: toHm(to), bf: bf == null ? null : toHm(bf), bt: bt == null ? null : toHm(bt), m };
  if (!tokenSlots({ FromTime: p.f, ToTime: p.t, BreakFrom: p.bf, BreakTo: p.bt, TokenMinutes: m }).length) throw bad(`${who}: this timing gives no tokens: widen the time or shorten the minutes`);
  return p;
}

router.get('/token-schedule', h(async (req, res) => {
  const days = (await loadDaySchedules()).map((d) => ({ ...d, Tokens: tokenSlots(d).length }));
  const sum = (vt) => days.filter((d) => d.VisitType === vt).reduce((n, d) => n + d.Tokens, 0);
  res.json({ days, totals: { Clinic: sum('Clinic'), All: sum('Clinic') } });
}));

// Several rows of the same day and session are its doctors, in order.
// Body: { days: [{ DayName, VisitType, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes, BranchId, DoctorId }] } — open timings only.
router.post('/token-schedule', h(async (req, res) => {
  const list = Array.isArray(req.body?.days) ? req.body.days : [];
  if (!list.length) throw bad('Add timing for at least one day');
  const ps = list.map(checkDay);
  await ensureDaySchedule();
  const branchIds = (await query('SELECT BranchId FROM Branch WHERE IsActive=1')).map((r) => r.BranchId);
  const doctors = await query("SELECT EmployeeId, Name FROM Employee WHERE IsActive=1 AND EmpType='Doctor'");
  const places = await query('SELECT EmployeeId, BranchId FROM EmployeeBranch');
  ps.forEach((p, i) => {
    p.br = Number(list[i].BranchId) || null;
    if (p.br && !branchIds.includes(p.br)) throw bad(`${p.d} ${p.s}: branch not found`);
    p.dr = Number(list[i].DoctorId) || null;
    if (!p.dr) return;
    const doc = doctors.find((d) => d.EmployeeId === p.dr);
    if (!doc) throw bad(`${p.d} ${p.s}: doctor not found`);
    const at = places.filter((x) => x.EmployeeId === p.dr).map((x) => x.BranchId); // none = all branches
    if (p.br && at.length && !at.includes(p.br)) throw bad(`${p.d} ${p.s}: ${doc.Name} does not work at this branch`);
  });
  ps.forEach((p, i) => {
    const same = (x) => x.d === p.d && x.v === p.v && x.s === p.s;
    p.q = ps.slice(0, i).filter(same).length + 1;
    if (!p.dr && ps.filter(same).length > 1) throw bad(`${p.d} ${p.s}: choose a doctor for each time slot`);
    // One doctor cannot be in two places at once; "Any doctor" counts as everyone. Different doctors may sit together.
    for (const x of ps.slice(0, i).filter((y) => y.d === p.d && y.v === p.v && (!y.dr || !p.dr || y.dr === p.dr))) {
      const who = doctors.find((d) => d.EmployeeId === (p.dr || x.dr))?.Name;
      if (x.s === p.s) {
        if (toMin(x.f) < toMin(p.t) && toMin(p.f) < toMin(x.t)) throw bad(`${p.d} ${p.s}: ${who} has two time slots at the same time`);
      } else {
        const [mo, ev] = x.s === 'Morning' ? [x, p] : [p, x];
        if (toMin(ev.f) < toMin(mo.t)) throw bad(`${p.d}: ${who ? `${who}'s ` : ''}Evening must start after Morning ends`);
      }
    }
  });
  await withTransaction(async (tx) => {
    await query('DELETE FROM TokenDayDoctor; DELETE FROM TokenDaySchedule', {}, tx);
    for (const p of ps) {
      const [table, seq, q] = p.q > 1 ? ['TokenDayDoctor', 'Seq, ', '@q,'] : ['TokenDaySchedule', '', ''];
      await query(`INSERT INTO ${table} (DayName, VisitType, Session, ${seq}FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes, BranchId, DoctorId)
        VALUES (@d,@v,@s,${q}@f,@t,@bf,@bt,@m,@br,@dr)`, p, tx);
    }
  });
  res.json({ ok: true });
}));

const validDate = (d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw bad('Select a date'); return String(d); };

// A day's tokens per visit type (Clinic only), free and booked; the doctor on a token is optional.
// A signed-in doctor gets their own tokens and the "any doctor" ones; a token there that another doctor's patient has
// only says that it is taken.
router.get('/tokens', h(async (req, res) => {
  const date = validDate(req.query.date);
  const doc = docOf(req);
  const day = DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const all = await loadDaySchedules();
  await ensureBranchSchema();
  const booked = await query(`${BOOKING_SELECT.replace('SELECT', "SELECT CONVERT(VARCHAR(5), b.ConfirmTime, 108) AS TokenTime, ISNULL(b.VisitType, 'Clinic') AS TokenVisitType,")}
    WHERE CAST(b.ConfirmTime AS DATE)=@dt AND b.TokenNo IS NOT NULL AND b.Status<>'Cancelled'`, { dt: date });
  // Per visit type: that day's tokens. A type with no timing that day shows no free tokens; tokens already
  // booked always show (also any beyond the current timing), so they can still be printed or cancelled.
  const groups = VISIT_TYPES.map((vt) => {
    const own = (x) => !doc || !x.DoctorId || x.DoctorId === doc;
    const mine = booked.filter((b) => b.TokenVisitType === vt);
    const open = daySlots(all, day, vt).filter((s) => own(s) || (doc && mine.some((b) => b.TokenNo === s.TokenNo && b.DoctorId === doc)));
    const slots = open.map((s) => {
      const Booking = mine.find((b) => b.TokenNo === s.TokenNo) || null;
      return { ...s, No: Booking ? seenNo(Booking) : s.No, Booking: Booking && !own(Booking) ? { Taken: true, Status: 'Booked', PatientName: 'Booked' } : Booking }; // a booked token keeps the number the patient was given
    });
    for (const b of mine.filter(own)) if (!slots.some((s) => s.TokenNo === b.TokenNo)) slots.push({ TokenNo: b.TokenNo, No: seenNo(b), Time: b.TokenTime, Booking: b });
    slots.sort((x, y) => x.TokenNo - y.TokenNo);
    return { VisitType: vt, works: open.length > 0, slots };
  });
  res.json({ schedule: all.length ? true : null, date, day, works: groups.some((g) => g.works), groups });
}));

// The token a booking asks for ({ Date, VisitType, TokenNo }): today or later, a working day for that
// visit type, and a token in that day's timing. doc: a signed-in doctor, who books only their own tokens and the
// "any doctor" ones. Returns { date, vt, slot }.
async function wantedSlot(b, doc) {
  const date = validDate(b.Date);
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (date < todayStr) throw bad('Appointments can be booked only for today or a future date');
  const day = DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const vt = visitType(b.VisitType);
  const open = daySlots(await loadDaySchedules(), day, vt);
  if (!open.length) throw bad(`${day} has no ${vt} timing in the token schedule`);
  const slot = open.find((s) => s.TokenNo === Number(b.TokenNo));
  if (!slot) throw bad('That token is not in the token schedule');
  if (doc && slot.DoctorId && slot.DoctorId !== doc) throw bad(`This is ${slot.DoctorName}'s token`, 403);
  return { date, vt, slot };
}

// The current minute on the clinic's clock (GETDATE(), as for every saved time): a token before it has passed.
const NOW_MINUTE = 'DATEADD(minute, DATEDIFF(minute, 0, GETDATE()), 0)';

// Locks that day's token so two desks can't hand out the same one; fails if someone else holds it.
async function claimToken(tx, date, vt, slot, exceptBookingId = 0) {
  const taken = await query(`SELECT BookingId FROM Booking WITH (UPDLOCK, HOLDLOCK)
    WHERE CAST(ConfirmTime AS DATE)=@dt AND TokenNo=@tn AND ISNULL(VisitType, 'Clinic')=@vt AND Status<>'Cancelled' AND BookingId<>@x`,
  { dt: date, tn: slot.TokenNo, vt, x: exceptBookingId }, tx);
  if (taken.length) throw bad(`${slotName(vt, slot)} is already taken`);
}

// One token per patient per day: any booking that day that is not cancelled (Confirmed, Examined or Billed) blocks another.
async function oneTokenPerDay(tx, patientId, date, exceptId = 0) {
  const [d] = await query(`SELECT TOP 1 p.Name, b.TokenNo, b.DoctorTokenNo, ISNULL(b.VisitType, 'Clinic') AS VisitType, CONVERT(VARCHAR(5), b.ConfirmTime, 108) AS Tm
    FROM Booking b JOIN Patient p ON p.PatientId=b.PatientId
    WHERE b.PatientId=@p AND b.Status<>'Cancelled' AND CAST(b.ConfirmTime AS DATE)=@dt AND b.BookingId<>@id
    ORDER BY b.ConfirmTime`, { p: Number(patientId), dt: date, id: exceptId }, tx);
  if (!d) return;
  const [h, m] = d.Tm.split(':').map(Number);
  const at = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  throw bad(d.TokenNo
    ? `${d.Name} already has ${d.VisitType} token ${seenNo(d)} (${at}) on that day. One token per patient per day.`
    : `${d.Name} already has a visit at ${at} on that day. One token per patient per day.`);
}

router.post('/tokens', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const doc = docOf(req);
  const { date, vt, slot } = await wantedSlot(b, doc);
  let doctorId = slot.DoctorId || null; // the session's doctor; picked at the desk only when the session has none
  if (doc) doctorId = doc;
  else if (b.DoctorId && !slot.DoctorId) {
    const [d] = await query(`SELECT EmployeeId FROM Employee WHERE EmployeeId=@id AND EmpType='Doctor' AND IsActive=1`, { id: Number(b.DoctorId) });
    if (!d) throw bad('Doctor not found');
    doctorId = d.EmployeeId;
  }
  // A session held at one branch decides the branch; otherwise it is the one picked at the desk.
  const branchId = slot.BranchId || await pickBranch(b.BranchId);
  const row = await withTransaction(async (tx) => {
    await claimToken(tx, date, vt, slot);
    await oneTokenPerDay(tx, b.PatientId, date);
    const [r] = await query(`INSERT INTO Booking (PatientId, DoctorId, BookingType, ConfirmTime, Notes, CreatedBy, TokenNo, DoctorTokenNo, VisitType, BranchId)
      OUTPUT INSERTED.BookingId VALUES (@p, @d, @bt, CAST(@w AS DATETIME), @n, @u, @tn, @no, @vt, @br)`, {
      p: Number(b.PatientId), d: doctorId, bt: b.BookingType || 'Booking', w: `${date} ${slot.Time}`, n: nz(b.Notes), u: req.user.userName, tn: slot.TokenNo, no: slot.No, vt, br: branchId,
    }, tx);
    return r;
  });
  const [full] = await query(`${BOOKING_SELECT} WHERE b.BookingId=@id`, { id: row.BookingId });
  const whatsapp = b.SendWhatsApp ? await sendTemplateToPatient(b.PatientId, b.TemplateId, row.BookingId) : null;
  res.json({ ...full, whatsapp });
}));

// Moves a confirmed booking to another date and/or token. Patient and notes stay; the branch and doctor follow the
// new session, if it has them.
router.put('/bookings/:id/move', h(async (req, res) => {
  const id = Number(req.params.id);
  const [bk] = await query("SELECT BookingId, PatientId, Status, TokenNo, ISNULL(VisitType, 'Clinic') AS VisitType, CONVERT(CHAR(10), ConfirmTime, 23) AS Dt FROM Booking WHERE BookingId=@id", { id });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status !== 'Confirmed') throw bad(`Cannot change a booking that is already ${bk.Status}`);
  const { date, vt, slot } = await wantedSlot(req.body || {}, docOf(req));
  await ensureBranchSchema();
  const [late] = await query(`SELECT 1 AS x WHERE CAST(@w AS DATETIME) < ${NOW_MINUTE}`, { w: `${date} ${slot.Time}` });
  if (late) throw bad(`The time of ${slotName(vt, slot)} has already passed today. Pick a later token.`);
  await withTransaction(async (tx) => {
    await claimToken(tx, date, vt, slot, id);
    await oneTokenPerDay(tx, bk.PatientId, date, id);
    await query(`UPDATE Booking SET ConfirmTime=CAST(@w AS DATETIME), TokenNo=@tn, DoctorTokenNo=@no, VisitType=@vt, BranchId=ISNULL(@br, BranchId), DoctorId=ISNULL(@dr, DoctorId) WHERE BookingId=@id`,
      { w: `${date} ${slot.Time}`, tn: slot.TokenNo, no: slot.No, vt, id, br: slot.BranchId || null, dr: slot.DoctorId || null }, tx);
  });
  const [full] = await query(`${BOOKING_SELECT} WHERE b.BookingId=@id`, { id });
  res.json(full);
}));

// Swaps two booked patients' tokens: each takes the other's date, time and token number. Body: { WithBookingId }.
// Notes stay with the patient; the branch and doctor follow the new session, if it has them (as in a move).
router.put('/bookings/:id/swap', h(async (req, res) => {
  const id = Number(req.params.id);
  const other = Number(req.body?.WithBookingId);
  if (!other || other === id) throw bad('Select the patient to swap with');
  const all = await loadDaySchedules();
  await ensureCheckIn();
  await withTransaction(async (tx) => {
    const rows = await query(`SELECT b.BookingId, b.PatientId, p.Name, b.Status, b.CheckInTime, b.TokenNo, b.DoctorTokenNo, ISNULL(b.VisitType, 'Clinic') AS VisitType,
        CONVERT(CHAR(10), b.ConfirmTime, 23) AS Dt, CONVERT(VARCHAR(8), b.ConfirmTime, 108) AS Tm,
        CASE WHEN CAST(b.ConfirmTime AS DATE) < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS IsPast,
        CASE WHEN b.ConfirmTime < ${NOW_MINUTE} THEN 1 ELSE 0 END AS TimePassed
      FROM Booking b WITH (UPDLOCK, HOLDLOCK) JOIN Patient p ON p.PatientId=b.PatientId WHERE b.BookingId IN (@a, @b)`, { a: id, b: other }, tx);
    const x = rows.find((r) => r.BookingId === id); const y = rows.find((r) => r.BookingId === other);
    if (!x || !y) throw bad('Appointment not found', 404);
    for (const r of [x, y]) {
      if (r.Status !== 'Confirmed') throw bad(`${r.Name}'s appointment is already ${r.Status}, so it cannot be swapped`);
      if (r.CheckInTime) throw bad(`${r.Name} has already arrived, so the appointment cannot be swapped`);
      if (!r.TokenNo) throw bad(`${r.Name} has no booked token to swap`);
      if (r.IsPast) throw bad(`${r.Name}'s appointment date is over, so it cannot be swapped`);
      if (r.TimePassed) throw bad(`The time of ${r.Name}'s token ${seenNo(r)} has already passed today, so it cannot be swapped`);
    }
    if (x.PatientId === y.PatientId) throw bad('Both appointments are of the same patient');
    if (x.Dt !== y.Dt) {
      await oneTokenPerDay(tx, x.PatientId, y.Dt, x.BookingId);
      await oneTokenPerDay(tx, y.PatientId, x.Dt, y.BookingId);
    }
    for (const [to, from] of [[x, y], [y, x]]) {
      const next = slotOn(all, from.Dt, from.VisitType, from.TokenNo);
      await query('UPDATE Booking SET ConfirmTime=CAST(@w AS DATETIME), TokenNo=@tn, DoctorTokenNo=@no, VisitType=@vt, BranchId=ISNULL(@br, BranchId), DoctorId=ISNULL(@dr, DoctorId) WHERE BookingId=@id',
        { w: `${from.Dt} ${from.Tm}`, tn: from.TokenNo, no: seenNo(from), vt: from.VisitType, br: next?.BranchId || null, dr: next?.DoctorId || null, id: to.BookingId }, tx);
    }
  });
  const rows = await query(`${BOOKING_SELECT} WHERE b.BookingId IN (@a, @b)`, { a: id, b: other });
  res.json({ booking: rows.find((r) => r.BookingId === id), other: rows.find((r) => r.BookingId === other) });
}));

/* ---------- Follow-up patients ---------- */
// One row per scheduled follow-up date of each patient's latest visit.
// A date counts as Confirmed when the patient has a booking on it or before the next scheduled date.
router.get('/follow-ups', h(async (req, res) => {
  const { from, to } = req.query;
  res.json(await query(`
    WITH fu AS (
      SELECT VisitFollowUpId, VisitId, FollowUpDate,
             LEAD(FollowUpDate) OVER (PARTITION BY VisitId ORDER BY FollowUpDate) AS NextDate,
             ROW_NUMBER() OVER (PARTITION BY VisitId ORDER BY FollowUpDate) AS SessionNo,
             COUNT(*) OVER (PARTITION BY VisitId) AS Sessions
      FROM VisitFollowUp)
    SELECT fu.VisitFollowUpId, fu.FollowUpDate, fu.SessionNo, fu.Sessions,
           v.VisitId, v.VisitDate, v.AssessmentNotes, v.PatientId,
           p.PatientCode, p.Name AS PatientName, p.MobileNo, v.DoctorId, e.Name AS DoctorName,
           CASE WHEN EXISTS (SELECT 1 FROM Booking b WHERE b.PatientId=v.PatientId AND b.Status<>'Cancelled'
                              AND CAST(b.ConfirmTime AS DATE) >= fu.FollowUpDate
                              AND (fu.NextDate IS NULL OR CAST(b.ConfirmTime AS DATE) < fu.NextDate)) THEN 'Confirmed'
                WHEN fu.FollowUpDate < CAST(GETDATE() AS DATE) THEN 'Missed'
                ELSE 'Pending' END AS FollowUpStatus
    FROM fu
    JOIN Visit v ON v.VisitId=fu.VisitId
    JOIN Patient p ON p.PatientId=v.PatientId
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    WHERE ${MINE('v')} AND (@f IS NULL OR fu.FollowUpDate >= @f) AND (@t IS NULL OR fu.FollowUpDate <= @t)
      AND NOT EXISTS (SELECT 1 FROM Visit v2 WHERE v2.PatientId=v.PatientId AND v2.VisitId>v.VisitId)
    ORDER BY fu.FollowUpDate, p.Name`, { f: nz(from) || null, t: nz(to) || null, doc: docOf(req) }));
}));

// Move one follow-up date (Follow-up Patients screen). Visit.FollowUpDate keeps the earliest of the visit's dates.
router.put('/follow-ups/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const d = String(req.body?.FollowUpDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw bad('Enter a valid follow-up date');
  const [fu] = await query(`SELECT f.VisitFollowUpId, f.VisitId, CONVERT(char(10), v.VisitDate, 23) AS VisitDay
    FROM VisitFollowUp f JOIN Visit v ON v.VisitId=f.VisitId WHERE f.VisitFollowUpId=@id`, { id });
  if (!fu) throw bad('Follow-up not found', 404);
  if (d < fu.VisitDay) throw bad('Follow-up date cannot be before the visit date');
  const [dup] = await query('SELECT 1 AS x FROM VisitFollowUp WHERE VisitId=@v AND FollowUpDate=@d AND VisitFollowUpId<>@id',
    { v: fu.VisitId, d, id });
  if (dup) throw bad('This patient already has a follow-up on that date');
  await withTransaction(async (tx) => {
    await query('UPDATE VisitFollowUp SET FollowUpDate=@d WHERE VisitFollowUpId=@id', { d, id }, tx);
    await query('UPDATE Visit SET FollowUpDate=(SELECT MIN(FollowUpDate) FROM VisitFollowUp WHERE VisitId=@v) WHERE VisitId=@v',
      { v: fu.VisitId }, tx);
  });
  res.json({ ok: true });
}));

/* ---------- Treatment master ---------- */
router.get('/treatments', h(async (req, res) => {
  res.json(await query('SELECT * FROM Treatment WHERE IsActive=1 ORDER BY TreatmentName'));
}));

router.post('/treatments', h(async (req, res) => {
  const b = req.body || {};
  if (!b.TreatmentName?.trim()) throw bad('Treatment is required');
  const p = { n: b.TreatmentName.trim(), e: nz(b.Exercise), f: num(b.Fee) };
  if (b.TreatmentId) {
    await query('UPDATE Treatment SET TreatmentName=@n, Exercise=@e, Fee=@f WHERE TreatmentId=@id', { ...p, id: b.TreatmentId });
  } else {
    await query('INSERT INTO Treatment (TreatmentName, Exercise, Fee) VALUES (@n,@e,@f)', p);
  }
  res.json({ ok: true });
}));

router.delete('/treatments/:id', h(async (req, res) => {
  await query('UPDATE Treatment SET IsActive=0 WHERE TreatmentId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Follow-up options ---------- */
// Entries the doctor adds to the Examine "Visit" (repeat every N days) and "For" (span of N days)
// drop-downs. The built-in choices live in the frontend; only added ones are stored here.
const FOLLOW_UP_KINDS = ['repeat', 'span'];
let followUpTableReady = null;
const ensureFollowUpOptionTable = () => {
  followUpTableReady ||= query(`
    IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='FollowUpOption' AND xtype='U')
    CREATE TABLE FollowUpOption (
        OptionId  INT IDENTITY(1,1) PRIMARY KEY,
        Kind      NVARCHAR(10) NOT NULL,
        Label     NVARCHAR(60) NOT NULL,
        Days      INT NOT NULL,
        CreatedBy NVARCHAR(100) NULL,
        CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_FollowUpOption UNIQUE (Kind, Days)
    );`).catch((e) => { followUpTableReady = null; throw e; });
  return followUpTableReady;
};

router.get('/follow-up-options', h(async (req, res) => {
  await ensureFollowUpOptionTable();
  res.json(await query('SELECT OptionId, Kind, Label, Days FROM FollowUpOption ORDER BY Kind, Days'));
}));

router.post('/follow-up-options', h(async (req, res) => {
  const b = req.body || {};
  const label = String(b.Label || '').trim();
  const days = Math.round(Number(b.Days));
  if (!FOLLOW_UP_KINDS.includes(b.Kind)) throw bad('Invalid option type');
  if (!label) throw bad('Name is required');
  if (label.length > 60) throw bad('Name is too long');
  if (!Number.isFinite(days) || days < 1 || days > 365) throw bad('Days must be between 1 and 365');
  await ensureFollowUpOptionTable();
  const [dup] = await query('SELECT OptionId, Kind, Label, Days FROM FollowUpOption WHERE Kind=@k AND Days=@d', { k: b.Kind, d: days });
  if (dup) return res.json(dup); // same number of days already listed: reuse it
  const [row] = await query(`INSERT INTO FollowUpOption (Kind, Label, Days, CreatedBy)
    OUTPUT INSERTED.OptionId, INSERTED.Kind, INSERTED.Label, INSERTED.Days VALUES (@k, @l, @d, @u)`,
  { k: b.Kind, l: label, d: days, u: req.user.userName });
  res.json(row);
}));

// Rename an entry; the new name may change its number of days too.
router.put('/follow-up-options/:id', h(async (req, res) => {
  const b = req.body || {};
  const id = Number(req.params.id);
  const label = String(b.Label || '').trim();
  const days = Math.round(Number(b.Days));
  if (!label) throw bad('Name is required');
  if (label.length > 60) throw bad('Name is too long');
  if (!Number.isFinite(days) || days < 1 || days > 365) throw bad('Days must be between 1 and 365');
  await ensureFollowUpOptionTable();
  const [cur] = await query('SELECT OptionId, Kind FROM FollowUpOption WHERE OptionId=@id', { id });
  if (!cur) throw bad('Entry not found', 404);
  const [dup] = await query('SELECT 1 AS x FROM FollowUpOption WHERE Kind=@k AND Days=@d AND OptionId<>@id', { k: cur.Kind, d: days, id });
  if (dup) throw bad('That number of days is already in the list');
  const [row] = await query(`UPDATE FollowUpOption SET Label=@l, Days=@d
    OUTPUT INSERTED.OptionId, INSERTED.Kind, INSERTED.Label, INSERTED.Days WHERE OptionId=@id`, { l: label, d: days, id });
  res.json(row);
}));

router.delete('/follow-up-options/:id', h(async (req, res) => {
  await ensureFollowUpOptionTable();
  await query('DELETE FROM FollowUpOption WHERE OptionId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Examine ---------- */
// "Save draft": what the doctor has entered so far, kept apart from Visit so that an unfinished visit
// never counts as examined (dashboard, history, billing, follow-ups). Removed when the visit is completed.
let draftReady = null;
const ensureDraftSchema = () => {
  draftReady ||= query(`
    IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='VisitDraft' AND xtype='U')
    CREATE TABLE VisitDraft (
        BookingId INT NOT NULL PRIMARY KEY CONSTRAINT FK_VisitDraft_Booking REFERENCES Booking(BookingId),
        Data      NVARCHAR(MAX) NOT NULL,
        SavedBy   NVARCHAR(100) NULL,
        SavedAt   DATETIME NOT NULL DEFAULT GETDATE()
    );`).catch((e) => { draftReady = null; throw e; });
  return draftReady;
};

router.get('/bookings/:id/draft', h(async (req, res) => {
  await ensureDraftSchema();
  const [d] = await query('SELECT Data, SavedBy, SavedAt FROM VisitDraft WHERE BookingId=@id', { id: Number(req.params.id) || 0 });
  res.json(d ? { ...d, Data: JSON.parse(d.Data) } : { Data: null });
}));

router.put('/bookings/:id/draft', h(async (req, res) => {
  await ensureDraftSchema();
  const id = Number(req.params.id) || 0;
  const data = req.body?.Data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw bad('Nothing to save');
  const json = JSON.stringify(data);
  if (json.length > 200000) throw bad('The draft is too long');
  await withTransaction(async (tx) => {
    const [bk] = await query('SELECT Status FROM Booking WITH (UPDLOCK) WHERE BookingId=@id', { id }, tx);
    if (!bk) throw bad('Booking not found', 404);
    if (bk.Status !== 'Confirmed') throw bad(`This visit is already ${bk.Status}`);
    await query(`UPDATE VisitDraft SET Data=@j, SavedBy=@u, SavedAt=GETDATE() WHERE BookingId=@id;
      IF @@ROWCOUNT = 0 INSERT INTO VisitDraft (BookingId, Data, SavedBy) VALUES (@id, @j, @u);`, { id, j: json, u: req.user.userName }, tx);
  });
  res.json({ ok: true });
}));

// Medicine names used in earlier prescriptions, most used first (suggestions while typing).
router.get('/medicines', h(async (req, res) => {
  await ensureAssessmentSchema();
  const rows = await query(`SELECT TOP 500 x.Name FROM Visit v
    CROSS APPLY OPENJSON(CASE WHEN ISJSON(v.AssessmentData)=1 THEN v.AssessmentData END, '$.prescription') WITH (Name NVARCHAR(200) '$.medicine') x
    WHERE x.Name <> '' GROUP BY x.Name ORDER BY COUNT(*) DESC, x.Name`);
  res.json(rows.map((r) => r.Name));
}));

// The structured Assessment Notes form (histories, observation, palpation, examination, special tests)
// arrives as an object and is kept as JSON in Visit.AssessmentData.
function assessmentData(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('Invalid assessment details');
  const s = JSON.stringify(v);
  if (s.length > 100000) throw bad('Assessment details are too long');
  return s === '{}' ? null : s;
}
const withAssessment = (v) => {
  let data = null;
  try { data = v.AssessmentData ? JSON.parse(v.AssessmentData) : null; } catch { /* leave empty */ }
  return { ...v, AssessmentData: data };
};

// Follow-up dates from the form: FollowUpDates (list) or the older single FollowUpDate.
function followUpDates(b) {
  const list = Array.isArray(b.FollowUpDates) ? b.FollowUpDates : (b.FollowUpDate ? [b.FollowUpDate] : []);
  const out = [...new Set(list.filter(Boolean).map((d) => String(d).slice(0, 10)))].sort();
  if (out.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw bad('Invalid follow-up date');
  if (out.length > 90) throw bad('Too many follow-up dates');
  return out;
}

async function saveFollowUps(visitId, dates, tx) {
  await query('DELETE FROM VisitFollowUp WHERE VisitId=@v', { v: visitId }, tx);
  for (const d of dates) await query('INSERT INTO VisitFollowUp (VisitId, FollowUpDate) VALUES (@v, @d)', { v: visitId, d }, tx);
}

const followUpsOf = async (visitIds) => (visitIds.length
  ? query(`SELECT VisitId, CONVERT(CHAR(10), FollowUpDate, 23) AS D FROM VisitFollowUp
      WHERE VisitId IN (SELECT value FROM STRING_SPLIT(@ids, ',')) ORDER BY FollowUpDate`, { ids: visitIds.join(',') })
  : []);

router.post('/visits', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const treatments = Array.isArray(b.treatments) ? b.treatments : [];
  const treatmentFee = treatments.reduce((s, t) => s + num(t.Fee), 0);
  const dates = followUpDates(b);
  const ad = assessmentData(b.AssessmentData);
  await ensureAssessmentSchema();
  await ensureDraftSchema();
  const doc = docOf(req); // a doctor's own visit, whatever the page sends
  const out = await withTransaction(async (tx) => {
    if (b.BookingId) {
      const [bk] = await query('SELECT Status FROM Booking WITH (UPDLOCK) WHERE BookingId=@id', { id: Number(b.BookingId) }, tx);
      if (!bk) throw bad('Booking not found', 404);
      if (bk.Status !== 'Confirmed') throw bad(`This patient is already ${bk.Status}`);
    }
    const [v] = await query(`INSERT INTO Visit (BookingId, PatientId, DoctorId, AssessmentNotes, AssessmentData, FollowUpDate, DoctorFee, TreatmentFee, CreatedBy)
      OUTPUT INSERTED.VisitId VALUES (@b, @p, @d, @n, @ad, @fu, @df, @tf, @u)`, {
      ad,
      b: b.BookingId ? Number(b.BookingId) : null, p: Number(b.PatientId), d: doc || (b.DoctorId ? Number(b.DoctorId) : null),
      n: nz(b.AssessmentNotes), fu: dates[0] || null, df: num(b.DoctorFee), tf: treatmentFee, u: req.user.userName,
    }, tx);
    await saveFollowUps(v.VisitId, dates, tx);
    for (const t of treatments) {
      await query(`INSERT INTO VisitTreatment (VisitId, TreatmentId, TreatmentName, Exercise, Fee)
        VALUES (@v, @tid, @n, @e, @f)`, {
        v: v.VisitId, tid: t.TreatmentId ? Number(t.TreatmentId) : null, n: String(t.TreatmentName || ''),
        e: nz(t.Exercise), f: num(t.Fee),
      }, tx);
    }
    if (b.BookingId) await query(`UPDATE Booking SET Status='Examined', DoctorId=ISNULL(DoctorId, @doc) WHERE BookingId=@id; DELETE FROM VisitDraft WHERE BookingId=@id`, { id: Number(b.BookingId), doc }, tx);
    return v;
  });
  res.json(out);
}));

// The assessment recorded for a booking (to edit it again from the Confirm Patient List).
router.get('/visits/by-booking/:bookingId', h(async (req, res) => {
  await ensureAssessmentSchema();
  const [v] = await query('SELECT TOP 1 * FROM Visit WHERE BookingId=@b ORDER BY VisitId DESC', { b: Number(req.params.bookingId) });
  if (!v) throw bad('No assessment recorded for this booking', 404);
  const treatments = await query('SELECT * FROM VisitTreatment WHERE VisitId=@v ORDER BY VisitTreatmentId', { v: v.VisitId });
  const fus = await followUpsOf([v.VisitId]);
  res.json({ ...withAssessment(v), treatments, FollowUpDates: fus.map((x) => x.D) });
}));

// Update an assessment: notes, follow-up, fee and the treatment list (replaced). Not once it is billed.
router.put('/visits/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const treatments = Array.isArray(b.treatments) ? b.treatments : [];
  const treatmentFee = treatments.reduce((s, t) => s + num(t.Fee), 0);
  const dates = followUpDates(b);
  const ad = assessmentData(b.AssessmentData);
  await ensureAssessmentSchema();
  await withTransaction(async (tx) => {
    const [v] = await query('SELECT IsBilled, BookingId FROM Visit WITH (UPDLOCK) WHERE VisitId=@id', { id }, tx);
    if (!v) throw bad('Assessment not found', 404);
    if (v.IsBilled) throw bad('This visit is already billed and cannot be changed');
    await query(`UPDATE Visit SET AssessmentNotes=@n, AssessmentData=@ad, FollowUpDate=@fu, DoctorFee=@df, TreatmentFee=@tf WHERE VisitId=@id`, {
      id, ad, n: nz(b.AssessmentNotes), fu: dates[0] || null, df: num(b.DoctorFee), tf: treatmentFee,
    }, tx);
    await saveFollowUps(id, dates, tx);
    await query('DELETE FROM VisitTreatment WHERE VisitId=@id', { id }, tx);
    for (const t of treatments) {
      await query(`INSERT INTO VisitTreatment (VisitId, TreatmentId, TreatmentName, Exercise, Fee)
        VALUES (@v, @tid, @n, @e, @f)`, {
        v: id, tid: t.TreatmentId ? Number(t.TreatmentId) : null, n: String(t.TreatmentName || ''),
        e: nz(t.Exercise), f: num(t.Fee),
      }, tx);
    }
    if (v.BookingId) await query(`UPDATE Booking SET Status='Examined' WHERE BookingId=@b AND Status='Confirmed'`, { b: v.BookingId }, tx);
  });
  res.json({ ok: true });
}));

/* ---------- Patient History (visit-wise) ---------- */
router.get('/visits', h(async (req, res) => {
  const { patientId } = req.query;
  if (!patientId) throw bad('patientId is required');
  await ensureAssessmentSchema();
  await ensureVitalSchema();
  const visits = await query(`
    SELECT v.*, e.Name AS DoctorName, bl.BillId, bl.BillNo, bl.NetAmount, bk.VisitTokenNo, bk.BookingType,
      ${VITAL_FIELDS.map((k) => `vs.${k}`).join(', ')}
    FROM Visit v
    LEFT JOIN Booking bk ON bk.BookingId=v.BookingId
    LEFT JOIN VitalSign vs ON vs.BookingId=v.BookingId
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    LEFT JOIN Bill bl ON bl.VisitId=v.VisitId
    WHERE v.PatientId=@p AND ${MINE('v')} ORDER BY v.VisitDate DESC`, { p: Number(patientId), doc: docOf(req) });
  const items = visits.length ? await query(`SELECT vt.* FROM VisitTreatment vt
    JOIN Visit v ON v.VisitId=vt.VisitId WHERE v.PatientId=@p`, { p: Number(patientId) }) : [];
  const fus = await followUpsOf(visits.map((v) => v.VisitId));
  res.json(visits.map((v) => ({
    ...withAssessment(v),
    treatments: items.filter((i) => i.VisitId === v.VisitId),
    FollowUpDates: fus.filter((x) => x.VisitId === v.VisitId).map((x) => x.D),
  })));
}));

// Patient History: patients with at least one completed visit, latest visit first.
router.get('/patient-history', h(async (req, res) => {
  await ensureBranchSchema();
  res.json(await query(`
    SELECT TOP 500 p.PatientId, p.PatientCode, p.Name, p.Age, p.Gender, p.MobileNo, b.BranchName, v.VisitCount, v.LastVisit
    FROM Patient p
    JOIN (SELECT PatientId, COUNT(*) AS VisitCount, MAX(VisitDate) AS LastVisit FROM Visit vm WHERE ${MINE('vm')} GROUP BY PatientId) v ON v.PatientId=p.PatientId
    LEFT JOIN Branch b ON b.BranchId=p.BranchId
    WHERE p.IsActive=1
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%')
    ORDER BY v.LastVisit DESC, p.PatientId DESC`, { s: String(req.query.search || '').trim(), doc: docOf(req) }));
}));

/* ---------- Billing ---------- */
// Unbilled visits. ?from= and ?to= (YYYY-MM-DD) limit it to the visits of those days; ?search= name, mobile or Patient ID.
router.get('/billing/pending', h(async (req, res) => {
  const { from, to, search = '' } = req.query;
  for (const d of [from, to]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw bad('Invalid date');
  res.json(await query(`
    SELECT TOP 500 v.VisitId, v.VisitDate, v.PatientId, v.DoctorFee, v.TreatmentFee, p.PatientCode, p.Name AS PatientName,
           p.MobileNo, e.Name AS DoctorName
    FROM Visit v JOIN Patient p ON p.PatientId=v.PatientId
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    WHERE v.IsBilled=0 AND ${MINE('v')} AND (@f IS NULL OR CAST(v.VisitDate AS DATE) >= @f) AND (@t IS NULL OR CAST(v.VisitDate AS DATE) <= @t)
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%')
    ORDER BY v.VisitDate DESC`, { f: nz(from) || null, t: nz(to) || null, s: String(search).trim(), doc: docOf(req) }));
}));

router.post('/bills', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const df = num(b.DoctorFee), tf = num(b.TreatmentFee), disc = num(b.Discount);
  if (df < 0 || tf < 0 || disc < 0) throw bad('Amounts cannot be less than zero');
  const net = df + tf - disc;
  if (net < 0) throw bad('Discount cannot exceed the total');
  const out = await withTransaction(async (tx) => {
    if (b.VisitId) {
      const [v] = await query('SELECT IsBilled, BookingId, PatientId FROM Visit WITH (UPDLOCK) WHERE VisitId=@id', { id: Number(b.VisitId) }, tx);
      if (!v) throw bad('Visit not found', 404);
      if (v.IsBilled) throw bad('This visit is already billed');
      if (v.PatientId !== Number(b.PatientId)) throw bad('This visit belongs to another patient');
      await query('UPDATE Visit SET IsBilled=1 WHERE VisitId=@id', { id: Number(b.VisitId) }, tx);
      if (v.BookingId) await query(`UPDATE Booking SET Status='Billed' WHERE BookingId=@id`, { id: v.BookingId }, tx);
    }
    const [row] = await query(`INSERT INTO Bill (VisitId, PatientId, DoctorFee, TreatmentFee, Discount, NetAmount, PaymentMode, CreatedBy)
      OUTPUT INSERTED.BillId VALUES (@v, @p, @df, @tf, @d, @net, @pm, @u)`, {
      v: b.VisitId ? Number(b.VisitId) : null, p: Number(b.PatientId), df, tf, d: disc, net,
      pm: b.PaymentMode || 'Cash', u: req.user.userName,
    }, tx);
    return row;
  });
  res.json(out);
}));

router.get('/bills', h(async (req, res) => {
  const { from, to, search = '' } = req.query;
  res.json(await query(`
    SELECT bl.*, p.PatientCode, p.Name AS PatientName, p.MobileNo
    FROM Bill bl JOIN Patient p ON p.PatientId=bl.PatientId
    WHERE ${BILL_SEEN('bl')} AND (@f IS NULL OR CAST(bl.BillDate AS DATE) >= @f) AND (@t IS NULL OR CAST(bl.BillDate AS DATE) <= @t)
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%' OR bl.BillNo LIKE '%'+@s+'%')
    ORDER BY bl.BillId DESC`, { f: nz(from) || null, t: nz(to) || null, s: String(search).trim(), doc: docOf(req) }));
}));

router.get('/bills/:id', h(async (req, res) => {
  const bill = await loadBill(req.params.id);
  if (!bill) throw bad('Bill not found', 404);
  res.json(bill);
}));

/* ---------- Dashboard ---------- */
// Revenue is sent only to people who can open Patient Bill (NULL for everyone else). A doctor's figures are their own,
// except the patient counts: patients are common to everyone.
router.get('/dashboard', h(async (req, res) => {
  const [r] = await query(`
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @month DATE = DATEADD(DAY, 1 - DAY(@today), @today);
    DECLARE @money BIT = CASE WHEN @role = 'Admin' OR EXISTS (SELECT 1 FROM MenuAccess WHERE UserId=@uid AND ScreenKey='billing') THEN 1 ELSE 0 END;
    SELECT
      (SELECT COUNT(*) FROM Patient p WHERE IsActive=1) AS TotalPatients,
      (SELECT COUNT(*) FROM Patient p WHERE IsActive=1 AND CAST(CreatedAt AS DATE)=@today) AS NewPatients,
      (SELECT COUNT(*) FROM Booking b WHERE CAST(ConfirmTime AS DATE)=@today AND Status<>'Cancelled' AND ${MINE('b')}) AS TodayConfirmed,
      (SELECT COUNT(*) FROM Booking b WHERE CAST(ConfirmTime AS DATE)=@today AND Status='Confirmed' AND ${MINE('b')}) AS Waiting,
      (SELECT COUNT(*) FROM Visit v WHERE CAST(VisitDate AS DATE)=@today AND ${MINE('v')}) AS Examined,
      (SELECT COUNT(*) FROM VisitFollowUp f JOIN Visit v ON v.VisitId=f.VisitId WHERE f.FollowUpDate=@today AND ${MINE('v')}
         AND NOT EXISTS (SELECT 1 FROM Visit v2 WHERE v2.PatientId=v.PatientId AND v2.VisitId>v.VisitId)) AS FollowUpsToday,
      (SELECT COUNT(*) FROM Employee WHERE IsActive=1) AS TotalStaff,
      (SELECT COUNT(*) FROM AppUser WHERE IsActive=1) AS TotalUsers,
      CASE WHEN @money=1 THEN (SELECT ISNULL(SUM(NetAmount),0) FROM Bill bl WHERE CAST(BillDate AS DATE)=@today AND ${BILL_SEEN('bl')}) END AS TodayCollection,
      CASE WHEN @money=1 THEN (SELECT ISNULL(SUM(NetAmount),0) FROM Bill bl WHERE BillDate >= @month AND BillDate < DATEADD(MONTH, 1, @month) AND ${BILL_SEEN('bl')}) END AS MonthCollection,
      (SELECT COUNT(*) FROM Visit v WHERE IsBilled=0 AND ${MINE('v')}) AS PendingBills`,
  { uid: Number(req.user.id), role: String(req.user.role || ''), doc: docOf(req) });
  res.json(r);
}));

export default router;
