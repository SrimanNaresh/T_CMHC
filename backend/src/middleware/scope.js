// Who sees which records. Admin and Reception: everything. A Doctor: only their own bookings, visits and bills,
// and the ones not given to any doctor yet. Patients themselves (registration details and files) are common to everyone;
// PATIENT_SEEN limits only what hangs on a patient without a visit: couriers, bills and image notes.
import { Router } from 'express';
import { query, bad } from '../db/query.js';

// AppUser.EmployeeId: the doctor a Doctor sign-in belongs to. Users made without it are matched by name, once,
// if exactly one doctor has that name; a rename later does not break the link.
let ready = null;
export const ensureUserLink = () => {
  ready ||= query(`IF COL_LENGTH('AppUser', 'EmployeeId') IS NULL ALTER TABLE AppUser ADD EmployeeId INT NULL;`)
    .then(() => query(`UPDATE u SET EmployeeId = x.Id FROM AppUser u
      CROSS APPLY (SELECT MIN(e.EmployeeId) AS Id, COUNT(*) AS N FROM Employee e
                   WHERE e.EmpType='Doctor' AND e.IsActive=1 AND e.Name=u.FullName) x
      WHERE u.Role='Doctor' AND u.EmployeeId IS NULL AND x.N=1`))
    .catch((e) => { ready = null; throw e; });
  return ready;
};

// After requireAuth. The role comes from the user's record, so a change (or making the user inactive) counts at once.
export async function loadScope(req, res, next) {
  try {
    await ensureUserLink();
    const [u] = await query('SELECT Role, EmployeeId FROM AppUser WHERE UserId=@id AND IsActive=1', { id: Number(req.user.id) || 0 });
    if (!u) return res.status(401).json({ error: 'User not found or inactive' });
    req.user.role = u.Role;
    req.doctorId = u.Role === 'Doctor' ? u.EmployeeId || 0 : null; // 0 = not linked to a doctor
    return next();
  } catch (e) {
    console.error('scope', e.message);
    return res.status(500).json({ error: 'Server error: ' + e.message });
  }
}

// The value of @doc below: the signed-in doctor, or null for people who see everything.
export function docOf(req) {
  if (req.doctorId === null) return null;
  if (!req.doctorId) throw bad("This sign-in is not linked to a doctor. Ask an Admin to pick the doctor's name again in User Accounts.", 403);
  return req.doctorId;
}

// SQL conditions; the query needs @doc. t = alias of a Booking or Visit.
export const MINE = (t) => `(@doc IS NULL OR ${t}.DoctorId IS NULL OR ${t}.DoctorId=@doc)`;
// p = SQL for a PatientId. A doctor's patients: booked with or seen by them, or not with any doctor yet (new patients).
export const PATIENT_SEEN = (p) => `(@doc IS NULL
  OR EXISTS (SELECT 1 FROM Booking sb WHERE sb.PatientId=${p} AND sb.Status<>'Cancelled' AND sb.DoctorId=@doc)
  OR EXISTS (SELECT 1 FROM Visit sv WHERE sv.PatientId=${p} AND sv.DoctorId=@doc)
  OR NOT (EXISTS (SELECT 1 FROM Booking sb WHERE sb.PatientId=${p} AND sb.Status<>'Cancelled' AND sb.DoctorId IS NOT NULL)
    OR EXISTS (SELECT 1 FROM Visit sv WHERE sv.PatientId=${p} AND sv.DoctorId IS NOT NULL)))`;
// bl = alias of a Bill: by its visit's doctor; a bill without a visit goes with the patient.
export const BILL_SEEN = (bl) => `(@doc IS NULL OR EXISTS (SELECT 1 FROM Visit bv WHERE bv.VisitId=${bl}.VisitId AND ${MINE('bv')})
  OR (${bl}.VisitId IS NULL AND ${PATIENT_SEEN(`${bl}.PatientId`)}))`;

const byPatient = (table, key) => `SELECT CASE WHEN ${PATIENT_SEEN('r.PatientId')} THEN 1 ELSE 0 END AS Ok FROM ${table} r WHERE r.${key}=@id`;
const RECORDS = {
  booking: `SELECT CASE WHEN ${MINE('r')} THEN 1 ELSE 0 END AS Ok FROM Booking r WHERE r.BookingId=@id`,
  visit: `SELECT CASE WHEN ${MINE('r')} THEN 1 ELSE 0 END AS Ok FROM Visit r WHERE r.VisitId=@id`,
  bill: `SELECT CASE WHEN ${BILL_SEEN('r')} THEN 1 ELSE 0 END AS Ok FROM Bill r WHERE r.BillId=@id`,
  followUp: `SELECT CASE WHEN ${MINE('r')} THEN 1 ELSE 0 END AS Ok FROM VisitFollowUp f JOIN Visit r ON r.VisitId=f.VisitId WHERE f.VisitFollowUpId=@id`,
  patient: byPatient('Patient', 'PatientId'),
  courier: byPatient('Courier', 'CourierId'),
  mark: byPatient('PatientImageMark', 'MarkId'),
};
// Refuses another doctor's record; one that does not exist is left to the route's own "not found".
async function check(kind, id, doc) {
  const [r] = await query(RECORDS[kind], { id: Number(id) || 0, doc });
  if (r && !r.Ok) throw bad(kind === 'patient' ? "This is another doctor's patient" : 'This belongs to another doctor', 403);
}

// Every route that opens or changes one record, by the ids in its path, query and body.
const guard = Router();
const wrap = (fn) => (req, res, next) => {
  if (req.doctorId === null) return next();
  return Promise.resolve().then(() => fn(req, docOf(req))).then(() => next())
    .catch((e) => res.status(e.status || 500).json({ error: e.status ? e.message : 'Server error: ' + e.message }));
};
const path = (base, kind) => guard.all([`${base}/:id`, `${base}/:id/*`], wrap(async (req, doc) => {
  if (Number(req.params.id)) await check(kind, req.params.id, doc); // not a number: /patients/next-id, /patients/bulk
}));
path('/bookings', 'booking');
path('/visits/by-booking', 'booking');
path('/visits', 'visit');
path('/bills', 'bill');
path('/follow-ups', 'followUp');
path('/couriers', 'courier');
path('/patient-image-marks', 'mark');
guard.delete('/patients/:id', wrap((req, doc) => check('patient', req.params.id, doc))); // shared, but not another doctor's to delete
// Any patient can be opened, edited and booked; the lists behind these send a doctor only their own records.
const COMMON = /^\/(patients|tokens|bookings|visits|whatsapp)(\/|$)/i;
guard.use(wrap(async (req, doc) => {
  const b = req.body || {};
  const common = COMMON.test(req.path);
  if (req.query.patientId && !common) await check('patient', req.query.patientId, doc);
  for (const [k, kind] of [['PatientId', 'patient'], ['BookingId', 'booking'], ['WithBookingId', 'booking'], ['VisitId', 'visit'], ['BillId', 'bill']]) {
    if (b[k] && !(common && kind === 'patient')) await check(kind, b[k], doc);
  }
}));
export const ownRecordsOnly = guard;
