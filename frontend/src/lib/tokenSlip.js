import { fClock, fDate } from './fmt';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Small token slips, one page per patient, printed from their own window. list: [{ data, slot, bk }]
export function printSlips(clinic, list) {
  const w = window.open('', '_blank', 'width=380,height=520');
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html><head><title>Token ${list.map((x) => x.slot.No).join(', ')}</title><style>
    body{font-family:Arial,sans-serif;margin:0;padding:16px;text-align:center;color:#111}
    .c{font-size:16px;font-weight:bold}.s{font-size:12px;color:#555}
    .t{font-size:64px;font-weight:bold;margin:8px 0;line-height:1}
    table{width:100%;font-size:13px;margin-top:10px;border-top:1px dashed #999;padding-top:8px;text-align:left}
    td:first-child{color:#555;width:40%}
    .slip+.slip{page-break-before:always;margin-top:24px}
    @page{size:80mm auto;margin:4mm}
  </style></head><body>
    ${list.map(({ data, slot, bk }) => `<div class="slip">
    <div class="c">${esc(clinic?.ClinicName || 'Care Multispeciality')}</div>
    ${bk.BranchName ? `<div style="font-size:14px;font-weight:bold;margin-top:2px">${esc(bk.BranchName)}</div>` : ''}
    ${bk.BranchAddress ? `<div class="s">${esc(bk.BranchAddress)}</div>` : ''}
    ${bk.BranchContactNo || clinic?.ContactNo ? `<div class="s">${esc(bk.BranchContactNo || clinic.ContactNo)}</div>` : ''}
    <div class="s" style="margin-top:10px">${esc(bk.DoctorName || (slot.VisitType || 'Clinic').toUpperCase())} · TOKEN NO</div>
    <div class="t">${slot.No}</div>
    <div style="font-size:15px;font-weight:bold">${esc(fClock(slot.Time))}</div>
    <table>
      <tr><td>Visit</td><td>${esc([slot.VisitType || 'Clinic', slot.Session].filter(Boolean).join(' · '))}</td></tr>
      <tr><td>Date</td><td>${esc(fDate(data.date))} (${esc(data.day)})</td></tr>
      ${bk.DoctorName ? `<tr><td>Doctor</td><td>${esc(bk.DoctorName)}</td></tr>` : ''}
      <tr><td>Patient</td><td>${esc(bk.PatientName)}</td></tr>
      <tr><td>Patient ID</td><td>${esc(bk.PatientCode)}</td></tr>
      ${bk.MobileNo ? `<tr><td>Mobile</td><td>${esc(bk.MobileNo)}</td></tr>` : ''}
    </table>
    <div class="s" style="margin-top:12px">Please arrive 10 minutes before your time.</div></div>`).join('')}
    <script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script>
  </body></html>`);
  w.document.close();
}
export const printSlip = (clinic, data, slot, bk) => printSlips(clinic, [{ data, slot, bk }]);
