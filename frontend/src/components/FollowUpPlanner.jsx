import { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { addDays, fDate, today } from '../lib/fmt';
import CreatableSelect from './CreatableSelect';
import { Button, Field, Input, useToast } from './ui';

// Follow-up schedule: how often and for how long, from a start date. Offsets 0..span-1 in steps.
const REPEATS = [['once', 'Single date', 0], ['daily', 'Daily', 1], ['alt', 'Alternate days', 2], ['3d', 'Every 3 days', 3], ['weekly', 'Weekly', 7]];
const SPANS = [[7, '1 week'], [14, '2 weeks'], [21, '3 weeks'], [30, '1 month']];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fDay = (ymd) => `${WEEKDAYS[new Date(`${ymd}T00:00:00`).getDay()]}, ${fDate(ymd)}`;
// Days in typed text: "4" / "4 days" / "every 4 days" -> 4, "6 weeks" -> 42, "2 months" -> 60. null if no number.
const parseDays = (text) => {
  const m = String(text).toLowerCase().match(/(\d+(?:\.\d+)?)\s*(days|day|d|weeks|week|wks|wk|w|months|month|mo|m)?\b/);
  if (!m) return null;
  const unit = (m[2] || 'd')[0];
  const days = Math.round(Number(m[1]) * (unit === 'w' ? 7 : unit === 'm' ? 30 : 1));
  return days >= 1 && days <= 365 ? days : null;
};
const planDates = ({ repeat, span, start }, repeats = REPEATS) => {
  const step = repeats.find((r) => r[0] === repeat)?.[2];
  if (!step) return [start];
  const out = [];
  for (let k = 0; k < span; k += step) out.push(addDays(start, k));
  return out;
};
export const customPlan = (dates) => ({ repeat: 'custom', span: 7, start: dates[0] || today(), dates });

// No follow-up until the doctor picks a date.
export const emptyPlan = () => ({ repeat: 'once', span: 7, start: today(), dates: [] });

export default function FollowUpPlanner({ plan, setPlan }) {
  const toast = useToast();
  const [extra, setExtra] = useState('');
  // Entries the clinic added to the Visit / For lists (saved in the database, shared by everyone).
  const [added, setAdded] = useState([]);
  useEffect(() => { api.get('/follow-up-options').then((r) => setAdded(r.data)).catch(() => {}); }, []);
  const repeats = useMemo(() => [...REPEATS, ...added.filter((o) => o.Kind === 'repeat' && !REPEATS.some((r) => r[2] === o.Days))
    .map((o) => [`every${o.Days}`, o.Label, o.Days, o.OptionId])].sort((a, b) => a[2] - b[2]), [added]);
  const spans = useMemo(() => [...SPANS, ...added.filter((o) => o.Kind === 'span' && !SPANS.some((s) => s[0] === o.Days))
    .map((o) => [o.Days, o.Label, o.OptionId])].sort((a, b) => a[0] - b[0]), [added]);
  const regen = (p) => setPlan({ ...p, dates: planDates(p, repeats) });

  // Add typed text as a new entry. A number of days already in the list just selects that entry.
  const addOption = async (kind, text) => {
    const days = parseDays(text);
    const list = kind === 'repeat' ? repeats : spans;
    const same = kind === 'repeat' ? list.find((r) => r[2] === days) : list.find((s) => s[0] === days);
    if (!same) {
      try {
        const { data } = await api.post('/follow-up-options', { Kind: kind, Label: text, Days: days });
        setAdded((cur) => [...cur.filter((o) => o.OptionId !== data.OptionId), data]);
        toast(`Added "${data.Label}" to the ${kind === 'repeat' ? 'Visit' : 'For'} list`);
        const key = kind === 'repeat' ? `every${data.Days}` : data.Days;
        const next = kind === 'repeat' ? { ...plan, repeat: key } : { ...plan, span: key };
        const withNew = kind === 'repeat' ? [...repeats, [key, data.Label, data.Days]] : repeats;
        setPlan({ ...next, dates: planDates(next, withNew) });
        return;
      } catch (e) { throw new Error(errMsg(e)); }
    }
    regen(kind === 'repeat' ? { ...plan, repeat: same[0] } : { ...plan, span: same[0] });
  };
  const removeOption = async (kind, o) => {
    if (!window.confirm(`Remove "${o.label}" from the ${kind === 'repeat' ? 'Visit' : 'For'} list?`)) return;
    try {
      await api.delete(`/follow-up-options/${o.id}`);
      setAdded((cur) => cur.filter((x) => x.OptionId !== o.id));
      // If it was the chosen one, fall back to a built-in choice.
      if (kind === 'repeat' && plan.repeat === o.value) regen({ ...plan, repeat: 'once' });
      if (kind === 'span' && plan.span === o.value) regen({ ...plan, span: 7 });
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  // Rename an entry. The name carries its days, so a rename can change how often / how long.
  const renameOption = async (kind, o, text) => {
    const days = parseDays(text);
    if (!days) throw new Error(kind === 'repeat' ? repeatHint(text) : spanHint(text));
    const list = kind === 'repeat' ? repeats : spans;
    const taken = list.find((x) => (kind === 'repeat' ? x[2] : x[0]) === days && x[kind === 'repeat' ? 3 : 2] !== o.id);
    if (taken) throw new Error(`"${taken[1]}" already has ${days} day${days === 1 ? '' : 's'}`);
    let data;
    try { ({ data } = await api.put(`/follow-up-options/${o.id}`, { Label: text, Days: days })); } catch (e) { throw new Error(errMsg(e)); }
    const nextAdded = added.map((x) => (x.OptionId === o.id ? data : x));
    setAdded(nextAdded);
    // If it was the chosen one, keep it chosen under its new days.
    if (kind === 'repeat' && plan.repeat === o.value) {
      const key = `every${data.Days}`;
      const withNew = [...repeats.filter((x) => x[3] !== o.id), [key, data.Label, data.Days, data.OptionId]];
      setPlan({ ...plan, repeat: key, dates: planDates({ ...plan, repeat: key }, withNew) });
    }
    if (kind === 'span' && plan.span === o.value) regen({ ...plan, span: data.Days });
  };
  const repeatHint = (t) => (parseDays(t) ? '' : 'Include a number of days, e.g. "Every 4 days"');
  const spanHint = (t) => (parseDays(t) ? '' : 'Include a length, e.g. "10 days", "6 weeks" or "2 months"');
  const setDates = (dates) => setPlan({ ...plan, repeat: 'custom', dates: [...new Set(dates)].sort() });
  const repeating = !['once', 'custom'].includes(plan.repeat);
  const n = plan.dates.length;
  return (
    <div>
      {/* From, repeat, duration and add-a-date on one line; the scheduled dates follow below. */}
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <Field label="Follow-up From" className="col-span-2 sm:w-[150px]">
          <Input type="date" min={today()} value={plan.start}
            onChange={(e) => e.target.value && regen({ ...plan, start: e.target.value, repeat: plan.repeat === 'custom' ? 'once' : plan.repeat })} />
        </Field>
        <Field label="Visit" className="min-w-0 sm:w-[170px]">
          <CreatableSelect aria-label="Visit" value={plan.repeat} placeholder="Type or pick…"
            options={[...repeats.map(([v, l, , id]) => ({ value: v, label: l, custom: !!id, id })),
              ...(plan.repeat === 'custom' ? [{ value: 'custom', label: 'Custom dates' }] : [])]}
            onChange={(v) => v !== 'custom' && regen({ ...plan, repeat: v })}
            onAdd={(t) => addOption('repeat', t)} canAdd={repeatHint} onDelete={(o) => removeOption('repeat', o)} onEdit={(o, t) => renameOption('repeat', o, t)} />
        </Field>
        <Field label="For" className="min-w-0 sm:w-[140px]">
          <CreatableSelect aria-label="For" value={plan.span} disabled={!repeating} placeholder="Type or pick…"
            options={spans.map(([v, l, id]) => ({ value: v, label: l, custom: !!id, id }))}
            onChange={(v) => regen({ ...plan, span: Number(v) })}
            onAdd={(t) => addOption('span', t)} canAdd={spanHint} onDelete={(o) => removeOption('span', o)} onEdit={(o, t) => renameOption('span', o, t)} />
        </Field>
        <Field label="Add Date" className="col-span-2 sm:col-span-1">
          <div className="flex items-center gap-1.5">
            <Input type="date" min={today()} value={extra} onChange={(e) => setExtra(e.target.value)} className="min-w-0 flex-1 sm:!w-[150px] sm:flex-none" aria-label="Add a follow-up date" />
            <Button type="button" variant="secondary" icon={Plus} disabled={!extra} onClick={() => { setDates([...plan.dates, extra]); setExtra(''); }}>Add</Button>
          </div>
        </Field>
        <div className="col-span-2 text-xs text-ink-500 sm:pb-2">
          {n === 0 ? 'No follow-up' : `${n} follow-up ${n === 1 ? 'date' : 'dates'}${n > 1 ? ` · ${fDate(plan.dates[0])} to ${fDate(plan.dates[n - 1])}` : ''}`}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {plan.dates.map((d) => (
          <span key={d} className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-brand-800">
            {fDay(d)}
            <button type="button" aria-label={`Remove ${fDate(d)}`} onClick={() => setDates(plan.dates.filter((x) => x !== d))}
              className="grid h-4 w-4 place-items-center rounded-full text-brand-600 hover:bg-brand-200"><X size={11} /></button>
          </span>
        ))}
      </div>
    </div>
  );
}
