import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, CalendarDays, CalendarPlus, Clock, IndianRupee, ListChecks, Repeat, UserCog, UserPlus, Users } from 'lucide-react';
import { fTime } from '../../lib/fmt';
import { Spinner } from '../../components/ui';
import { Banner, BookingDetails, Empty, PatientRow, QuickActions, STAGES, StageChip, StatTiles, TabBar, rupees, stageLink, useClinicDay, useSee } from '../../components/dashboard';

export default function AdminDashboard({ title, viewSwitch }) {
  const see = useSee();
  const { d, day, list, visits, inRange, count, seePatients } = useClinicDay();
  const [tab, setTab] = useState('ops');
  const [range, setRange] = useState('today');
  const arrived = inRange.today.filter((b) => b.stage > 0).length;
  const n = (v) => (list ? v : '—');

  const tiles = [
    { label: 'Total Patients', v: d?.TotalPatients, icon: Users, to: '/registration/patients', k: 'patientList', tone: 'brand' },
    { label: 'Total Staff', v: d?.TotalStaff, icon: Briefcase, to: '/registration/employee', k: 'employee', tone: 'teal', only: true },
    { label: 'User Accounts', v: d?.TotalUsers, icon: UserCog, to: '/config/users', k: 'users', tone: 'slate', only: true },
    { label: 'New Patients Today', v: d?.NewPatients, icon: UserPlus, to: '/registration/patients', k: 'patientList', tone: 'amber' },
    { label: "Today's Revenue", v: d?.TodayCollection == null ? null : rupees(d.TodayCollection), icon: IndianRupee, to: '/billing/patient', k: 'billing', tone: 'emerald', only: true },
    { label: 'Monthly Revenue', v: d?.MonthCollection == null ? null : rupees(d.MonthCollection), icon: CalendarDays, to: '/billing/patient', k: 'billing', tone: 'brand', only: true },
    { label: "Today's Bookings", v: list ? inRange.today.length : null, icon: CalendarPlus, to: '/booking/book', k: 'booking', tone: 'sky', only: true },
    { label: 'Follow-ups Today', v: d?.FollowUpsToday, icon: Repeat, to: '/booking/follow-up', k: 'followUp', tone: 'violet' },
  ].filter((t) => !t.only || see(t.k));

  const tabs = [
    { id: 'ops', label: "Today's Operations", short: 'Today', icon: ListChecks },
    { id: 'patients', label: "Today's Patients", short: 'Patients', icon: Clock, n: n(visits.length) },
    { id: 'bookings', label: 'Booking Details', short: 'Bookings', icon: CalendarDays, n: n(inRange.today.length + inRange.week.length) },
  ];
  const openBookings = (r) => { setRange(r); setTab('bookings'); };

  return (
    <div className="fit max-lg:space-y-3 lg:gap-3">
      <Banner title={title} note="Patients, bookings, staff and revenue at a glance" day={day}>{viewSwitch}</Banner>

      <div className="fit-grid grid gap-3 xl:grid-cols-[minmax(0,1fr)_17.5rem]">
        <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:!overflow-visible">
          <StatTiles tiles={tiles} />

          {seePatients && (
            <section className="flex min-h-0 flex-col rounded-2xl border border-ink-100 bg-white shadow-card lg:flex-1">
              <TabBar label="Today at the clinic" tabs={tabs} tab={tab} setTab={setTab} />
              {!list ? <Spinner /> : (
                <div role="tabpanel" className="fit-scroll flex-1 px-4 py-2 max-lg:max-h-[26rem] max-lg:overflow-y-auto">
                  {tab === 'ops' && (
                    <>
                      <p className="mb-1.5 text-13 text-ink-500">Where every patient stands right now</p>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        {STAGES.map((s, i) => {
                          const body = (
                            <span className={`flex h-full items-center gap-2.5 rounded-xl px-3 py-2 sm:block ${s.box}`}>
                              <s.icon size={17} className="shrink-0" />
                              <span className="block text-xl font-bold leading-tight tabular-nums sm:mt-1">{count(i)}</span>
                              <span className="block text-13 font-medium leading-tight">{s.label}</span>
                            </span>
                          );
                          return stageLink(i, see) ? <Link key={s.label} to={stageLink(i, see)} className="rounded-xl transition-shadow hover:shadow-elevated">{body}</Link> : <div key={s.label}>{body}</div>;
                        })}
                      </div>
                      <p className="mb-1.5 mt-2 text-13 text-ink-500">Bookings</p>
                      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-ink-100 sm:grid-cols-5">
                        {[['Booked today', inRange.today.length, 'today'], ['Arrived', arrived, 'today'], ['Not arrived yet', inRange.today.length - arrived, 'today'],
                          ['Tomorrow', inRange.tomorrow.length, 'tomorrow'], ['Next 7 days', inRange.week.length, 'week']].map(([label, v, r]) => (
                            <button key={label} type="button" onClick={() => openBookings(r)} className="flex items-baseline gap-2 px-3 py-1.5 text-left transition-colors hover:bg-brand-50/60 sm:border-l sm:border-ink-100 sm:first:border-l-0">
                              <span className="text-lg font-bold tabular-nums text-ink-900">{v}</span>
                              <span className="text-13 leading-tight text-ink-600">{label}</span>
                            </button>
                        ))}
                      </div>
                    </>
                  )}

                  {tab === 'patients' && (visits.length === 0
                    ? <Empty title="No patients yet today" note="Bookings and walk-ins for today show here." />
                    : (
                      <ul className="divide-y divide-ink-100">
                        {visits.map((r) => (
                          <PatientRow key={r.BookingId} r={r} no={r.VisitTokenNo} noTitle="Token No" when={`${r.BookingType || 'Walk-in'} · ${fTime(r.CheckInTime || r.ConfirmTime)}`}
                            extra={r.DoctorName} badge={<StageChip s={r.stage} />} to={stageLink(r.stage, see)} />
                        ))}
                      </ul>
                    ))}

                  {tab === 'bookings' && <BookingDetails inRange={inRange} day={day} range={range} setRange={setRange} />}
                </div>
              )}
            </section>
          )}
        </div>

        <QuickActions />
      </div>
    </div>
  );
}
