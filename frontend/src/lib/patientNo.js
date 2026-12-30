// Patient ID format of a branch, for the example shown while it is set up. The server gives the real
// ID (backend/src/utils/patientNo.js); keep the two the same.
export function finYear(style, now = new Date()) {
  if (style !== 'YY-YY' && style !== 'YYYY-YY') return style; // a year the clinic added
  const from = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1; // April to March
  return `${style === 'YYYY-YY' ? from : String(from).slice(-2)}-${String(from + 1).slice(-2)}`;
}

// First Patient ID of the branch, e.g. RSP/26-27/0001; '' when it has no numbering of its own.
export function firstPatientId({ PatientStartNo, PatientPrefix, PatientSuffix, FinYear }) {
  if (!PatientStartNo) return '';
  let head = PatientPrefix || '';
  if (FinYear) {
    const sep = /[/._-]$/.exec(head)?.[0] || '/';
    head = `${head && !head.endsWith(sep) ? head + sep : head}${finYear(FinYear)}${sep}`;
  }
  return head + PatientStartNo + (PatientSuffix || '');
}
