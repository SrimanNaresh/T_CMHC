import { useRef } from 'react';
import { Mic, Square, X } from 'lucide-react';
import { canSpeak, useSpeech } from '../lib/speech';
import { Textarea, useToast } from './ui';

// A text area with a microphone: what is spoken is added after the text already there.
// onRemove (optional) shows an × beside the heading.
export default function VoiceTextarea({ label, value, onChange, onRemove, lang, ...rest }) {
  const toast = useToast();
  // The newest text, also before the page is drawn again: two spoken phrases can arrive together.
  const latest = useRef(value);
  latest.current = value || '';
  const speech = useSpeech({
    lang,
    onProblem: (m) => toast(m, 'error'),
    onText: (said) => {
      const before = latest.current.replace(/[ \t]+$/, '');
      const starts = !before || /[.!?\n]$/.test(before);
      latest.current = `${before}${!before || before.endsWith('\n') ? '' : ' '}${starts ? said.charAt(0).toUpperCase() + said.slice(1) : said}`;
      onChange(latest.current);
    },
  });
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate text-13 font-semibold text-ink-800">{label}</span>
        {canSpeak && (
          <button type="button" onClick={speech.listening ? speech.stop : speech.start} aria-pressed={speech.listening}
            aria-label={speech.listening ? `Stop voice typing for ${label}` : `Speak ${label}`}
            className={`inline-flex h-7 shrink-0 lg:h-6 items-center gap-1 rounded-lg border px-2 text-12 font-medium transition-colors ${speech.listening ? 'border-red-600 bg-red-600 text-white' : 'border-ink-200 bg-white text-brand-700 hover:border-brand-300 hover:bg-brand-50'}`}>
            {speech.listening ? <><Square size={11} fill="currentColor" /> Stop</> : <><Mic size={14} /> Speak</>}
          </button>
        )}
        {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} title="Remove" className="grid h-7 w-7 shrink-0 lg:h-6 lg:w-6 place-items-center rounded-lg text-ink-400 hover:bg-red-50 hover:text-red-600"><X size={15} /></button>}
      </div>
      <Textarea aria-label={label} className="block" value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest} />
      {speech.listening && <p role="status" className="mt-1 text-12 text-red-700">{speech.heard || 'Listening… speak now'}</p>}
    </div>
  );
}
