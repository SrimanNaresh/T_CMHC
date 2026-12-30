// Vital signs: one record for each visit (Booking), taken after the patient has arrived.
import { Router } from 'express';
import { query, h, bad } from '../db/query.js';
import { docOf, MINE } from '../middleware/scope.js';
import { ensureCheckIn } from './clinicFlow.js';

const router = Router();

export const VITAL_SCHEMA_SQL = `
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='VitalSign' AND xtype='U')
CREATE TABLE VitalSign (
    VitalId      INT IDENTITY(1,1) PRIMARY KEY,
    BookingId    INT NOT NULL CONSTRAINT UQ_VitalSign_Booking UNIQUE CONSTRAINT FK_VitalSign_Booking REFERENCES Booking(BookingId),
    HeightCm     DECIMAL(5,1) NULL,
    WeightKg     DECIMAL(5,1) NULL,
    LeftSys      SMALLINT NULL,
    LeftDia      SMALLINT NULL,
    RightSys     SMALLINT NULL,
    RightDia     SMALLINT NULL,
    PulseRate    SMALLINT NULL,
    TemperatureF DECIMAL(4,1) NULL,
    SugarType    NVARCHAR(20) NULL,              -- Fasting | After food | Random
    SugarValue   SMALLINT NULL,                  -- mg/dL
    Comments     NVARCHAR(1000) NULL,
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedBy    NVARCHAR(100) NULL,
    UpdatedAt    DATETIME NULL
);`;
let ready = null;
export const ensureVitalSchema = () => {
  ready ||= ensureCheckIn().then(() => query(VITAL_SCHEMA_SQL)).catch((e) => { ready = null; throw e; });
  return ready;
};

// Allowed values, the same as frontend/src/lib/vitals.js. step 1 = whole numbers only.
const RANGES = {
  HeightCm: ['Height', 30, 250, 0.1], WeightKg: ['Weight', 0.5, 300, 0.1],
  LeftSys: ['Left BP (Sys)', 50, 300, 1], LeftDia: ['Left BP (Dia)', 20, 200, 1],
  RightSys: ['Right BP (Sys)', 50, 300, 1], RightDia: ['Right BP (Dia)', 20, 200, 1],
  PulseRate: ['Pulse rate', 30, 220, 1], TemperatureF: ['Temperature', 86, 113, 0.1],
  SugarValue: ['Blood sugar', 20, 800, 1],
};
const SUGAR_TYPES = ['Fasting', 'After food', 'Random'];

function readVitals(b) {
  const v = {};
  for (const [k, [name, min, max, step]] of Object.entries(RANGES)) {
    const t = String(b[k] ?? '').trim();
    if (!t) { v[k] = null; continue; }
    const ok = step === 1 ? /^\d+$/.test(t) : /^\d+(\.\d)?$/.test(t);
    if (!ok || Number(t) < min || Number(t) > max) throw bad(`${name} must be ${min} to ${max}${step === 1 ? '' : ', with at most one decimal'}`);
    v[k] = Number(t);
  }
  for (const s of ['Left', 'Right']) {
    const sys = v[`${s}Sys`]; const dia = v[`${s}Dia`];
    if ((sys === null) !== (dia === null)) throw bad(`Enter both Sys and Dia for the ${s.toLowerCase()} blood pressure`);
    if (sys !== null && sys <= dia) throw bad(`${s} blood pressure: Sys must be higher than Dia`);
  }
  v.SugarType = String(b.SugarType ?? '').trim() || null;
  if (v.SugarType && !SUGAR_TYPES.includes(v.SugarType)) throw bad('Blood sugar type is not valid');
  if ((v.SugarType === null) !== (v.SugarValue === null)) throw bad('Blood sugar needs both the type and the value');
  v.Comments = String(b.Comments ?? '').trim() || null;
  if (v.Comments?.length > 1000) throw bad('Comments can be at most 1000 letters');
  if (Object.values(v).every((x) => x === null)) throw bad('Enter at least one vital sign');
  return v;
}

export const VITAL_FIELDS = [...Object.keys(RANGES), 'SugarType', 'Comments'];
const VCOLS = VITAL_FIELDS.map((k) => `v.${k}`).join(', ');
const SELECT = `SELECT b.BookingId, b.PatientId, b.VisitTokenNo, b.ConfirmTime, b.CheckInTime, b.Status,
    p.PatientCode, p.Name AS PatientName, p.MobileNo, p.Age, p.Gender,
    v.VitalId, ${VCOLS}, ISNULL(v.UpdatedBy, v.CreatedBy) AS TakenBy, ISNULL(v.UpdatedAt, v.CreatedAt) AS TakenAt
  FROM Booking b
  JOIN Patient p ON p.PatientId = b.PatientId
  LEFT JOIN VitalSign v ON v.BookingId = b.BookingId`;
// Arrived = checked in (or already examined, for visits saved before check-in times were kept).
const ARRIVED = `b.Status <> 'Cancelled' AND (b.CheckInTime IS NOT NULL OR b.Status <> 'Confirmed')`;

// The day's arrived patients with their vital signs (VitalId NULL = not taken yet).
router.get('/vitals', h(async (req, res) => {
  await ensureVitalSchema();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
  res.json(await query(`${SELECT}
    WHERE CAST(b.ConfirmTime AS DATE) = ISNULL(CAST(@d AS DATE), CAST(GETDATE() AS DATE)) AND ${ARRIVED} AND ${MINE('b')}
    ORDER BY ISNULL(b.CheckInTime, b.ConfirmTime), b.BookingId`, { d: date, doc: docOf(req) }));
}));

router.get('/bookings/:id/vitals', h(async (req, res) => {
  await ensureVitalSchema();
  const [row] = await query(`${SELECT} WHERE b.BookingId=@id`, { id: Number(req.params.id) || 0 });
  if (!row) throw bad('Visit not found', 404);
  res.json(row);
}));

router.put('/bookings/:id/vitals', h(async (req, res) => {
  await ensureVitalSchema();
  const id = Number(req.params.id) || 0;
  const v = readVitals(req.body || {});
  const [bk] = await query(`SELECT b.Status, CASE WHEN ${ARRIVED} THEN 1 ELSE 0 END AS Arrived FROM Booking b WHERE b.BookingId=@id`, { id });
  if (!bk) throw bad('Visit not found', 404);
  if (bk.Status === 'Cancelled') throw bad('This appointment was cancelled');
  if (!bk.Arrived) throw bad('Confirm the patient in Patient Check-in first');
  await query(`SET XACT_ABORT ON; BEGIN TRAN;
    UPDATE VitalSign WITH (UPDLOCK, HOLDLOCK) SET ${VITAL_FIELDS.map((k) => `${k}=@${k}`).join(', ')}, UpdatedBy=@u, UpdatedAt=GETDATE() WHERE BookingId=@id;
    IF @@ROWCOUNT = 0
      INSERT INTO VitalSign (BookingId, ${VITAL_FIELDS.join(', ')}, CreatedBy) VALUES (@id, ${VITAL_FIELDS.map((k) => `@${k}`).join(', ')}, @u);
    COMMIT;`, { ...v, id, u: req.user?.userName || null });
  const [row] = await query(`${SELECT} WHERE b.BookingId=@id`, { id });
  res.json(row);
}));

export default router;
