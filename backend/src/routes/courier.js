// Courier: parcels (medicines) sent to patients. To send -> Sent -> Delivered (or Returned).
import { Router } from 'express';
import { query, h, bad } from '../db/query.js';
import { docOf, PATIENT_SEEN } from '../middleware/scope.js';

const router = Router();

export const COURIER_SCHEMA_SQL = `
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Courier' AND xtype='U')
CREATE TABLE Courier (
    CourierId     INT IDENTITY(1,1) PRIMARY KEY,
    CourierNo     AS ('CR' + RIGHT('000000' + CAST(CourierId AS VARCHAR(10)), 6)) PERSISTED,
    PatientId     INT NOT NULL CONSTRAINT FK_Courier_Patient REFERENCES Patient(PatientId),
    ReceiverName  NVARCHAR(150) NOT NULL,
    MobileNo      NVARCHAR(20) NOT NULL,
    Address       NVARCHAR(500) NOT NULL,
    Items         NVARCHAR(500) NOT NULL,
    CourierName   NVARCHAR(100) NULL,
    TrackingNo    NVARCHAR(60) NULL,
    Charge        DECIMAL(10,2) NOT NULL DEFAULT 0,
    PaymentMode   NVARCHAR(30) NULL,              -- NULL = the charge is not paid yet
    Status        NVARCHAR(20) NOT NULL DEFAULT 'To send',
    SentDate      DATE NULL,
    DeliveredDate DATE NULL,
    Notes         NVARCHAR(500) NULL,
    IsActive      BIT NOT NULL DEFAULT 1,
    CreatedBy     NVARCHAR(100) NULL,
    CreatedAt     DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedBy     NVARCHAR(100) NULL,
    UpdatedAt     DATETIME NULL
);`;
let ready = null;
const ensureCourierSchema = () => {
  ready ||= query(COURIER_SCHEMA_SQL).catch((e) => { ready = null; throw e; });
  return ready;
};

const STATUSES = ['To send', 'Sent', 'Delivered', 'Returned'];
const MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
const COLS = ['PatientId', 'ReceiverName', 'MobileNo', 'Address', 'Items', 'CourierName', 'TrackingNo', 'Charge', 'PaymentMode', 'Status', 'SentDate', 'DeliveredDate', 'Notes'];
const SELECT = `SELECT c.*, p.PatientCode, p.Name AS PatientName FROM Courier c JOIN Patient p ON p.PatientId=c.PatientId`;

function readCourier(b) {
  const text = (k, name, max, required) => {
    const t = String(b[k] ?? '').trim();
    if (required && !t) throw bad(`${name} is required`);
    if (t.length > max) throw bad(`${name} can be at most ${max} letters`);
    return t || null;
  };
  const date = (k, name) => {
    const t = String(b[k] ?? '').slice(0, 10);
    if (!t) return null;
    const d = new Date(`${t}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || isNaN(d) || d.toISOString().slice(0, 10) !== t || d.getUTCFullYear() < 2000) throw bad(`${name} is not valid`);
    return t;
  };
  const v = {
    PatientId: Number(b.PatientId) || 0,
    ReceiverName: text('ReceiverName', 'Receiver name', 150, true), MobileNo: text('MobileNo', 'Mobile No', 20, true),
    Address: text('Address', 'Address', 500, true), Items: text('Items', 'Parcel contents', 500, true),
    CourierName: text('CourierName', 'Courier company', 100), TrackingNo: text('TrackingNo', 'Tracking No', 60),
    Charge: Number(b.Charge || 0), PaymentMode: text('PaymentMode', 'Payment', 30),
    Status: String(b.Status || 'To send'), SentDate: date('SentDate', 'Sent date'), DeliveredDate: date('DeliveredDate', 'Delivered date'),
    Notes: text('Notes', 'Notes', 500),
  };
  if (!v.PatientId) throw bad('Select a patient');
  if (!/^\d{10}$/.test(v.MobileNo)) throw bad('Mobile No must be 10 digits');
  if (!(v.Charge >= 0 && v.Charge <= 1000000)) throw bad('Courier charge is not valid');
  if (v.PaymentMode && !MODES.includes(v.PaymentMode)) throw bad('Payment is not valid');
  if (!STATUSES.includes(v.Status)) throw bad('Status is not valid');
  if (v.Status === 'To send') v.SentDate = null;
  else {
    if (!v.CourierName) throw bad('Select the courier company');
    if (!v.SentDate) throw bad('Enter the sent date');
  }
  if (v.Status !== 'Delivered') v.DeliveredDate = null;
  else {
    if (!v.DeliveredDate) throw bad('Enter the delivered date');
    if (v.DeliveredDate < v.SentDate) throw bad('The delivered date cannot be before the sent date');
  }
  return v;
}
const one = async (id) => (await query(`${SELECT} WHERE c.CourierId=@id AND c.IsActive=1`, { id: Number(id) || 0 }))[0];

// ?status= one status, 'open' (still to send or on the way) or '' for all.
router.get('/couriers', h(async (req, res) => {
  await ensureCourierSchema();
  res.json(await query(`${SELECT.replace('SELECT', 'SELECT TOP 500')}
    WHERE c.IsActive=1 AND ${PATIENT_SEEN('c.PatientId')} AND (@st='' OR c.Status=@st OR (@st='open' AND c.Status IN ('To send', 'Sent')))
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%' OR c.ReceiverName LIKE '%'+@s+'%'
        OR c.MobileNo LIKE '%'+@s+'%' OR c.TrackingNo LIKE '%'+@s+'%' OR c.CourierNo LIKE '%'+@s+'%')
    ORDER BY c.CourierId DESC`, { st: String(req.query.status || ''), s: String(req.query.search || '').trim(), doc: docOf(req) }));
}));

router.post('/couriers', h(async (req, res) => {
  await ensureCourierSchema();
  const v = readCourier(req.body || {});
  const [p] = await query('SELECT PatientId FROM Patient WHERE PatientId=@id', { id: v.PatientId });
  if (!p) throw bad('Patient not found', 404);
  const [row] = await query(`INSERT INTO Courier (${COLS.join(', ')}, CreatedBy) OUTPUT INSERTED.CourierId
    VALUES (${COLS.map((k) => `@${k}`).join(', ')}, @u)`, { ...v, u: req.user?.userName || null });
  res.json(await one(row.CourierId));
}));

router.put('/couriers/:id', h(async (req, res) => {
  await ensureCourierSchema();
  const cur = await one(req.params.id);
  if (!cur) throw bad('Parcel not found', 404);
  const v = readCourier({ ...req.body, PatientId: cur.PatientId }); // a parcel stays with its patient
  await query(`UPDATE Courier SET ${COLS.map((k) => `${k}=@${k}`).join(', ')}, UpdatedBy=@u, UpdatedAt=GETDATE() WHERE CourierId=@id`,
    { ...v, id: cur.CourierId, u: req.user?.userName || null });
  res.json(await one(cur.CourierId));
}));

router.delete('/couriers/:id', h(async (req, res) => {
  await ensureCourierSchema();
  await query('UPDATE Courier SET IsActive=0, UpdatedBy=@u, UpdatedAt=GETDATE() WHERE CourierId=@id', { id: Number(req.params.id) || 0, u: req.user?.userName || null });
  res.json({ ok: true });
}));

export default router;
