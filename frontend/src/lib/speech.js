import { useEffect, useRef, useState } from 'react';

// Voice to text with the browser's own speech service (Chrome, Edge, Safari). It needs https or localhost,
// the microphone permission and an internet connection.
const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
export const canSpeak = !!Recognition;
export const VOICE_LANGS = [['en-IN', 'English'], ['ta-IN', 'தமிழ் (Tamil)']];

const PROBLEMS = {
  'not-allowed': 'Allow the microphone for this site in the browser, then try again',
  'service-not-allowed': 'Voice typing is blocked in this browser',
  'audio-capture': 'No microphone was found',
  network: 'Voice typing needs an internet connection',
  'no-speech': 'Nothing was heard. Tap the microphone and speak again',
  'language-not-supported': 'This language is not available for voice typing in this browser',
};
let running = null; // only one box listens at a time

// onText(text) gets each finished phrase; `heard` is what is being said right now.
export function useSpeech({ lang, onText, onProblem }) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const mine = useRef(null);
  const calls = useRef({});
  calls.current = { onText, onProblem };

  const stop = () => mine.current?.stop(); // what was already said still arrives
  useEffect(() => () => { const r = mine.current; mine.current = null; r?.abort(); }, []);

  const start = () => {
    running?.stop();
    const r = new Recognition();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = !/Android/i.test(navigator.userAgent); // Android repeats phrases when continuous
    r.onresult = (e) => {
      if (mine.current !== r) return;
      let now = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const text = e.results[i][0].transcript.trim();
        if (!e.results[i].isFinal) now += `${text} `;
        else if (text) calls.current.onText(text);
      }
      setHeard(now.trim());
    };
    r.onerror = (e) => { if (mine.current === r && e.error !== 'aborted') calls.current.onProblem?.(PROBLEMS[e.error] || 'Voice typing stopped. Try again'); };
    r.onend = () => {
      if (running === r) running = null;
      if (mine.current === r) { mine.current = null; setListening(false); setHeard(''); }
    };
    mine.current = r; running = r;
    try { r.start(); setListening(true); } catch { mine.current = null; running = null; calls.current.onProblem?.('Voice typing could not start. Try again'); }
  };
  return { listening, heard, start, stop };
}
