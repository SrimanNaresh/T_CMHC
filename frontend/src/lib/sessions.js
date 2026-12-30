// A session's tokens split by doctor: [slots of the first doctor, slots of the second, ...]. One list when a
// single doctor sits in it. A booked token outside the timing (no Seq) goes with the first.
export function byDoctor(slots) {
  const out = new Map();
  for (const s of slots) {
    const k = s.Seq || 1;
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(s);
  }
  return [...out.keys()].sort((a, b) => a - b).map((k) => out.get(k));
}

// The number people see on a booking: 1, 2, 3… for each doctor (older bookings have only the day's number).
export const bookedNo = (bk) => bk.DoctorTokenNo ?? bk.TokenNo;

// "Dr Rajesh's Morning token 3"
export const tokenName = (s) => [s.DoctorName ? `${s.DoctorName}'s` : s.VisitType, s.Session, `token ${s.No}`].filter(Boolean).join(' ');
