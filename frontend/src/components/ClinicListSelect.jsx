import { useEffect, useState } from 'react';
import api, { errMsg } from '../lib/api';
import { useToast } from './ui';
import CreatableSelect from './CreatableSelect';

// Drop-down over one of the clinic's own lists (AssessmentOption, `field`), with Add new / Edit / Delete inside
// the list. The record keeps the chosen text, so renaming or deleting an entry later never changes saved records.
// name = what the list is called in messages.
export default function ClinicListSelect({ field, name, value, onChange, ...rest }) {
  const toast = useToast();
  const [list, setList] = useState([]);
  useEffect(() => {
    api.get('/assessment-options').then((r) => setList(r.data.filter((o) => o.Field === field))).catch((e) => toast(errMsg(e), 'error'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = value || '';
  const options = list.map((o) => ({ value: o.Label, label: o.Label, custom: true, id: o.OptionId }));
  if (cur && !options.some((o) => o.value === cur)) options.unshift({ value: cur, label: cur });

  return (
    <CreatableSelect aria-label={name} value={cur} options={options} placeholder="Type or pick…" allowClear {...rest}
      onChange={(v) => onChange(v)}
      onAdd={async (t) => {
        try {
          const { data } = await api.post('/assessment-options', { Field: field, Label: t });
          setList((l) => (l.some((o) => o.OptionId === data.OptionId) ? l : [...l, data]));
          onChange(data.Label);
          toast(`Added "${data.Label}" to ${name}`);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onEdit={async (o, t) => {
        try {
          const { data } = await api.put(`/assessment-options/${o.id}`, { Label: t });
          setList((l) => l.map((x) => (x.OptionId === o.id ? data : x)));
          if (cur === o.label) onChange(data.Label);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onDelete={async (o) => {
        if (!window.confirm(`Remove "${o.label}" from the ${name} list?`)) return;
        try {
          await api.delete(`/assessment-options/${o.id}`);
          setList((l) => l.filter((x) => x.OptionId !== o.id));
          if (cur === o.label) onChange('');
        } catch (e) { toast(errMsg(e), 'error'); }
      }} />
  );
}
