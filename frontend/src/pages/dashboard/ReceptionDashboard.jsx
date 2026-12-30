import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, CalendarPlus, CheckCircle2, Footprints, HeartPulse, ListChecks, Phone, Receipt, Repeat, UserPlus } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fTime } from '../../lib/fmt';
import { WhatsAppIcon } from '../../lib/whatsapp';
import { waResult } from '../../components/ConfirmForm';
import VitalsModal from '../../components/VitalsModal';
import { Badge, Button, Spinner, useToast } from '../../components/ui';
import { bookedNo } from '../../lib/sessions';
import { Banner, BookingDetails, Empty, PatientRow, QuickActions, STAGES, StageChip, StatTiles, TabBar, useClinicDay, useSee } from '../../components/dashboard';

// The screens the front desk uses most, on top of Quick Actions.
const DESK_FIRST = ['confirmPatient', 'patientRegistration', 'booking', 'vitals', 'billing', 'followUp', 'patientList', 'courier'];

export default function ReceptionDashboard({ viewSwitch }) {
  const toast = useToast();
  const see = useSee();
  const { d, day, list, visits, inRange, count, followUps, seePatients, reload } = useClinicDay({ withFollowUps: see('followUp') });
  const [tab, setTab] = useState('queue');
  const [stage, setStage] = useState(null); // null = every patient of today
  const [range, setRange] = useState('today');
  const [busyId, setBusyId] = useState(null);
  const [vitalsFor, setVitalsFor] = useState(null); // BookingId
  const [sendWa, setSendWa] = useState(true); // WhatsApp the default template on Confirm, as in Patient Check-in
  const n = (v) => (list ? v : '—');

  const confirm = async (r) => {
    setBusyId(r.BookingId);
    try {
      const res = await api.put(`/bookings/${r.BookingId}/checkin`, { SendWhatsApp: sendWa });
      toast(`${r.PatientName} confirmed · Token No ${res.data.VisitTokenNo}`);
      waResult(toast, res.data.whatsapp);
    } catch (e) { toast(errMsg(e), 'error'); }
    await reload();
    setBusyId(null);
  };

  // The desk's next step for a patient, as a button; other steps show only where the patient is.
  const next = (r) => {
    if (r.stage === 0 && see('confirmPatient')) return <Button size="sm" icon={CheckCircle2} loading={busyId === r.BookingId} disabled={!!busyId} onClick={() => confirm(r)}>Confirm</Button>;
    if (r.stage === 1 && see('vitals')) return <Button size="sm" variant="secondary" icon={HeartPulse} onClick={() => setVitalsFor(r.BookingId)}>Vitals</Button>;
    if (r.stage === 3 && see('billing')) return <Link to="/billing/patient" className="btn-secondary !px-3 !py-1 !text-xs"><Receipt size={14} /> Bill</Link>;
    return <StageChip s={r.stage} />;
  };

  const tiles = [
    { label: "Today's Bookings", v: list ? inRange.today.length : null, icon: CalendarPlus, to: '/booking/book', k: 'booking', tone: 'sky', visits: true },
    { label: 'Walk-ins Today', v: list ? visits.filter((r) => r.BookingType === 'Walk-in').length : null, icon: Footprints, to: '/booking/confirm', k: 'confirmPatient', tone: 'amber', visits: true },
    { label: 'New Patients Today', v: d?.NewPatients, icon: UserPlus, to: '/registration/patients', k: 'patientList', tone: 'teal' },
    { label: 'Follow-ups Today', v: d?.FollowUpsToday, icon: Repeat, to: '/booking/follow-up', k: 'followUp', tone: 'violet' },
  ].filter((t) => !t.visits || seePatients);
  const tabs = [
    { id: 'queue', label: 'Front Desk', short: 'Desk', icon: ListChecks, n: n(visits.length) },
    { id: 'bookings', label: 'Booking Details', short: 'Bookings', icon: CalendarDays, n: n(inRange.today.length + inRange.week.length) },
    ...(see('followUp') ? [{ id: 'follow', label: 'Follow-ups Today', short: 'Follow-up', icon: Repeat, n: followUps ? followUps.length : '—' }] : []),
  ];
  const queue = stage === null ? visits : visits.filter((r) => r.stage === stage);

  return (
    <div className="fit max-lg:space-y-3 lg:gap-3">
      <Banner title="Reception Dashboard" note="Arrivals, bookings and follow-ups for the front desk" day={day}>{viewSwitch}</Banner>

      <div className="fit-grid grid gap-3 xl:grid-cols-[minmax(0,1fr)_17.5rem]">
        <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:!overflow-visible">
          <StatTiles tiles={tiles} />

          {seePatients && (
            <section className="flex min-h-0 flex-col rounded-2xl border border-ink-100 bg-white shadow-card lg:flex-1">
              <TabBar label="Front desk" tabs={tabs} tab={tab} setTab={setTab} />
              {!list ? <Spinner /> : (
                <>
                  {tab === 'queue' && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-4 pt-3">
                      {[[null, 'All', visits.length], ...STAGES.map((s, i) => [i, s.label, count(i)])].map(([id, label, c]) => (
                        <button key={label} type="button" aria-pressed={stage === id} onClick={() => setStage(id)}
                          className={`rounded-lg px-2.5 py-1 text-13 font-semibold transition-colors ${stage === id ? 'bg-brand-600 text-white' : id === null ? 'bg-ink-50 text-ink-600 hover:bg-ink-100' : `${STAGES[id].box} hover:brightness-95`}`}>
                          {label} <span className="tabular-nums">({c})</span>
                        </button>
                      ))}
                      {see('confirmPatient') && (
                        <label className="flex items-center gap-1.5 py-1 text-13 text-ink-600 sm:ml-auto" title="Sends the default WhatsApp template when you press Confirm">
                          <input type="checkbox" checked={sendWa} onChange={(e) => setSendWa(e.target.checked)} />
                          <span className="text-[#1DA851]"><WhatsAppIcon size={14} /></span> WhatsApp on Confirm
                        </label>
                      )}
                    </div>
                  )}
                  <div role="tabpanel" className="fit-scroll flex-1 px-4 pb-3 pt-2 max-lg:max-h-[26rem] max-lg:overflow-y-auto">
                    {tab === 'queue' && (queue.length === 0
                      ? <Empty title={visits.length ? `Nobody in ${STAGES[stage].label}` : 'No patients yet today'} note={visits.length ? 'Pick another step to see the other patients.' : 'Bookings and walk-ins for today show here.'} />
                      : (
                        <ul className="divide-y divide-ink-100">
                          {queue.map((r) => (
                            <PatientRow key={r.BookingId} r={r} no={r.VisitTokenNo} noTitle="Token No"
                              when={r.stage === 0 ? `Booked for ${fTime(r.ConfirmTime)}` : `${r.BookingType || 'Walk-in'} · ${fTime(r.CheckInTime || r.ConfirmTime)}`}
                              extra={[r.TokenNo && `B-Token ${bookedNo(r)}`, r.DoctorName].filter(Boolean).join(' · ')} badge={next(r)} />
                          ))}
                        </ul>
                      ))}

                    {tab === 'bookings' && <BookingDetails inRange={inRange} day={day} range={range} setRange={setRange} />}

                    {tab === 'follow' && (!followUps ? <Spinner /> : followUps.length === 0
                      ? <Empty title="No follow-ups due today" note="Patients asked to come back today show here." />
                      : (
                        <ul className="divide-y divide-ink-100">
                          {followUps.map((r) => (
                            <PatientRow key={r.VisitFollowUpId} r={r} no={<Repeat size={14} />} noTitle="Follow-up"
                              when={r.MobileNo ? <a href={`tel:${r.MobileNo}`} className="inline-flex items-center gap-1 text-brand-700 hover:underline"><Phone size={12} /> {r.MobileNo}</a> : 'No mobile'}
                              extra={r.DoctorName} badge={<Badge color={r.FollowUpStatus === 'Confirmed' ? 'green' : 'amber'}>{r.FollowUpStatus === 'Confirmed' ? 'Booked' : 'Not booked'}</Badge>} />
                          ))}
                        </ul>
                      ))}
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        <QuickActions first={DESK_FIRST} />
      </div>
      <VitalsModal bookingId={vitalsFor} onClose={() => setVitalsFor(null)} onSaved={reload} />
    </div>
  );
}
