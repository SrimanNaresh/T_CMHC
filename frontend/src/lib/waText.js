// WhatsApp bold: *text*. It works only within one line, with no space just inside the stars and no
// letter or digit just outside them.
const WORD = /[\p{L}\p{M}\p{N}{}_]/u;
const BOLD = /(?<![\p{L}\p{M}\p{N}*])\*(?![\s*])([^*\n]*[^*\s])\*(?![\p{L}\p{M}\p{N}*])/gu;

// [{ text, bold }] pieces of a message, for a preview.
export function boldParts(message) {
  const s = String(message || '');
  const out = [];
  let at = 0;
  for (const m of s.matchAll(BOLD)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), bold: false });
  return out;
}

// Turns bold on or off for the selection (whole words; the word at the cursor when nothing is selected;
// each line on its own). Returns the new message and the new selection.
export function toggleBold(message, from, to) {
  const s = String(message || '');
  let a = from; let b = to;
  while (a < b && /\s/.test(s[a])) a += 1;
  while (b > a && /\s/.test(s[b - 1])) b -= 1;
  while (a > 0 && WORD.test(s[a - 1]) && (a === b || WORD.test(s[a]))) a -= 1;
  while (b < s.length && WORD.test(s[b]) && (a === b || WORD.test(s[b - 1]))) b += 1;
  if (a === b) { // no word here: an empty pair to type in
    return { text: `${s.slice(0, a)}**${s.slice(a)}`, start: a + 1, end: a + 1 };
  }
  // Touching a bold piece: that whole piece becomes plain again.
  for (const m of s.matchAll(BOLD)) {
    const end = m.index + m[0].length;
    if (m.index <= a && b <= end) return { text: s.slice(0, m.index) + m[1] + s.slice(end), start: m.index, end: m.index + m[1].length };
  }
  const lines = s.slice(a, b).split('\n');
  const isBold = (l) => { const p = boldParts(l.trim()); return p.length === 1 && p[0].bold; };
  const off = lines.every((l) => !l.trim() || isBold(l));
  const next = lines.map((l) => {
    if (!l.trim()) return l;
    const plain = l.replace(BOLD, '$1');
    return off ? plain : plain.replace(/^(\s*)(.*?)(\s*)$/, '$1*$2*$3');
  }).join('\n');
  return { text: s.slice(0, a) + next + s.slice(b), start: a, end: a + next.length };
}
