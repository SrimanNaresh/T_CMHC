// Allowed vital sign values, the same as backend/src/routes/vitals.js: [name, min, max, whole numbers only].
export const RANGES = {
  HeightCm: ['Height', 30, 250], WeightKg: ['Weight', 0.5, 300],
  LeftSys: ['Left BP (Sys)', 50, 300, true], LeftDia: ['Left BP (Dia)', 20, 200, true],
  RightSys: ['Right BP (Sys)', 50, 300, true], RightDia: ['Right BP (Dia)', 20, 200, true],
  PulseRate: ['Pulse rate', 30, 220, true], TemperatureF: ['Temperature', 86, 113],
  SugarValue: ['Blood sugar', 20, 800, true],
};
export const SUGAR_TYPES = ['Fasting', 'After food', 'Random'];
export const VITAL_FIELDS = [...Object.keys(RANGES), 'SugarType', 'Comments'];

const text = (v) => String(v ?? '').trim();

// { field: message } for everything that cannot be saved.
export function vitalErrors(f) {
  const out = {};
  for (const [k, [name, min, max, whole]] of Object.entries(RANGES)) {
    const t = text(f[k]);
    if (t && (!/^\d+(\.\d)?$/.test(t) || (whole && t.includes('.')) || Number(t) < min || Number(t) > max)) {
      out[k] = `${name} must be ${min} to ${max}${whole ? '' : ', with at most one decimal'}`;
    }
  }
  for (const s of ['Left', 'Right']) {
    const sys = text(f[`${s}Sys`]); const dia = text(f[`${s}Dia`]);
    if (!sys !== !dia) out[sys ? `${s}Dia` : `${s}Sys`] ||= `Enter both Sys and Dia for the ${s.toLowerCase()} blood pressure`;
    else if (sys && !out[`${s}Sys`] && !out[`${s}Dia`] && Number(sys) <= Number(dia)) out[`${s}Sys`] = `${s} blood pressure: Sys must be higher than Dia`;
  }
  if (text(f.SugarType) && !text(f.SugarValue)) out.SugarValue = 'Enter the blood sugar value';
  return out;
}

// Short line for lists, e.g. "BP 120/80 · Pulse 72 · 98.6 °F".
export function vitalSummary(v) {
  return [
    v.LeftSys && `BP ${v.LeftSys}/${v.LeftDia}${v.RightSys ? ' (L)' : ''}`,
    v.RightSys && `${v.LeftSys ? '' : 'BP '}${v.RightSys}/${v.RightDia} (R)`,
    v.PulseRate && `Pulse ${v.PulseRate}`,
    v.TemperatureF && `${v.TemperatureF} °F`,
    v.WeightKg && `${v.WeightKg} kg`,
    v.HeightCm && `${v.HeightCm} cm`,
    v.SugarValue && `Sugar ${v.SugarValue} (${v.SugarType})`,
  ].filter(Boolean).join(' · ');
}
