import { MapPin, Stethoscope } from 'lucide-react';
import { initials } from '../lib/tones';

// The branch and doctor of a session (Token Generation); nothing for one that is open to any.
// tone: the doctor's colours, shown as a badge with the initials.
export default function SessionBranch({ slots, tone }) {
  const name = slots.find((s) => s.BranchName)?.BranchName;
  const doctor = slots.find((s) => s.DoctorName)?.DoctorName;
  return <>
    {name && <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-teal-700 px-2.5 py-0.5 text-sm font-bold text-white shadow-sm"><MapPin size={14} className="shrink-0" /><span className="truncate">{name}</span></span>}
    {doctor && <span className={`inline-flex min-w-0 items-center gap-1 text-13 font-semibold ${tone?.name || 'text-teal-800'}`}>
      {tone ? <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gradient-to-br text-10 font-bold text-white shadow-sm ${tone.badge}`}>{initials(doctor)}</span> : <Stethoscope size={13} className="shrink-0" />}<span className="truncate">{doctor}</span></span>}
  </>;
}
