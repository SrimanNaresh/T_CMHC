import { useEffect, useState } from 'react';
import api, { errMsg } from '../lib/api';
import { finYear } from '../lib/patientNo';
import { useToast } from './ui';
import CreatableSelect from './CreatableSelect';

// Financial Year in a branch's Patient ID. The two automatic years change by themselves every 1 April;
// the clinic can also keep its own years (Add new / Edit / Delete inside the list).
// onRenamed(from, to): branches using a renamed year follow it.
const AUTO = ['YY-YY', 'YYYY-YY'];

export default function FinYearSelect({ value, onChange, onRenamed }) {
  const toast = useToast();
  const [list, setList] = useState([]);
  useEffect(() => { api.get('/fin-years').then((r) => setList(r.data)).catch((e) => toast(errMsg(e), 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = value || '';
  const options = [
    { value: '', label: 'Not used' },
    ...AUTO.map((s) => ({ value: s, label: `${finYear(s)} (automatic)` })),
    ...list.map((y) => ({ value: y.Label, label: y.Label, custom: true, id: y.YearId })),
  ];
  if (cur && !options.some((o) => o.value === cur)) options.push({ value: cur, label: cur });

  return (
    <CreatableSelect aria-label="Financial Year" value={cur} options={options} alignRight onChange={onChange}
      canAdd={(t) => (/^[A-Za-z0-9/._-]{1,10}$/.test(t) ? '' : 'Up to 10 letters, numbers and - / . _')}
      onAdd={async (t) => {
        try {
          const { data } = await api.post('/fin-years', { Label: t });
          setList((l) => (l.some((y) => y.YearId === data.YearId) ? l : [data, ...l]));
          onChange(data.Label);
          toast(`Added "${data.Label}" to Financial Year`);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onEdit={async (o, t) => {
        try {
          const { data } = await api.put(`/fin-years/${o.id}`, { Label: t });
          setList((l) => l.map((y) => (y.YearId === o.id ? data : y)));
          onRenamed(o.value, data.Label);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onDelete={async (o) => {
        if (!window.confirm(`Remove "${o.label}" from the Financial Year list?`)) return;
        try {
          await api.delete(`/fin-years/${o.id}`);
          setList((l) => l.filter((y) => y.YearId !== o.id));
          if (cur === o.value) onChange('');
        } catch (e) { toast(errMsg(e), 'error'); }
      }} />
  );
}
