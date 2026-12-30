import { useState } from 'react';
import { LogIn, User, Lock, Eye, EyeOff, AlertCircle, UserPlus, CalendarCheck, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { errMsg } from '../lib/api';

// Sign-in: branded gradient backdrop; the card carries the logo and app name, and on wide screens what the app does sits on the left.
export default function Login() {
  const { login, clinic } = useAuth();
  const [f, setF] = useState({ userName: '', password: '' });
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try { await login(f.userName, f.password); } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  };

  const features = [
    [LayoutDashboard, 'Dashboard', "Today's patients, check-ins and follow-ups at a glance"],
    [UserPlus, 'Registration', 'Patients and staff'],
    [CalendarCheck, 'Appointment', 'Check-ins and follow-up schedule'],
  ];
  const logo = clinic.Logo || '/logo.svg';

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-sidebar-gradient px-4 py-8">
      <span className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-white/5" />
      <span className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-teal-400/10" />
      <span className="pointer-events-none absolute right-1/3 top-10 h-40 w-40 rounded-full bg-brand-400/10 blur-2xl" />

      <div className="relative grid w-full max-w-4xl items-center gap-8 lg:grid-cols-2">
        <div className="hidden text-white lg:block">
          <h2 className="font-display text-4xl font-bold leading-tight">T-Ayush</h2>
          <p className="mt-2 max-w-sm text-sm text-white/70">Multispeciality clinic management — from registration to follow-up.</p>
          <ul className="mt-7 space-y-3.5">
            {features.map(([Icon, title, text]) => (
              <li key={title} className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Icon size={18} /></span>
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-12 text-white/60">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto w-full max-w-[20.5rem] animate-fade-in overflow-hidden rounded-3xl bg-white shadow-[0_30px_70px_-20px_rgba(0,0,0,0.55)] ring-1 ring-white/20">
          <div className="relative overflow-hidden bg-gradient-to-r from-brand-700 to-teal-600 px-5 py-5">
            <span className="pointer-events-none absolute -right-10 -top-20 h-28 w-28 rounded-full bg-white/10" />
            <span className="pointer-events-none absolute -bottom-14 -left-8 h-28 w-28 rounded-full bg-white/5" />
            <div className="relative flex items-center justify-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-1.5 shadow-lg ring-2 ring-white/40">
                <img src={logo} alt="" className="h-full w-full object-contain" />
              </span>
              <h1 className="whitespace-nowrap text-white">
                <span className="block font-display text-[min(1rem,4.2vw)] font-bold leading-tight drop-shadow-sm sm:text-lg">CARE MULTISPECIALITY</span>
                <span className="mt-1 block text-11 font-semibold tracking-[0.2em] text-teal-100 sm:text-12 sm:tracking-[0.28em]">HOMOEOPATHY CLINIC</span>
              </h1>
            </div>
          </div>
          <form onSubmit={submit} className="space-y-3 px-6 pt-4">
            <p className="text-center text-13 font-medium text-ink-600">Sign in to continue</p>
            <div>
              <label htmlFor="login-user" className="label mb-1 font-semibold text-ink-700">Username</label>
              <div className="group relative">
                <User size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400 transition-colors group-focus-within:text-brand-500" />
                <input id="login-user" className="input min-h-[38px] rounded-xl bg-ink-50 pl-10 text-sm placeholder:text-13 focus:bg-white" autoFocus placeholder="Enter your username" autoComplete="username"
                  value={f.userName} onChange={(e) => setF({ ...f, userName: e.target.value })} />
              </div>
            </div>
            <div>
              <label htmlFor="login-pass" className="label mb-1 font-semibold text-ink-700">Password</label>
              <div className="group relative">
                <Lock size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400 transition-colors group-focus-within:text-brand-500" />
                <input id="login-pass" type={show ? 'text' : 'password'} className="input min-h-[38px] rounded-xl bg-ink-50 pl-10 pr-10 text-sm placeholder:text-13 focus:bg-white" placeholder="Enter your password" autoComplete="current-password"
                  value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
                <button type="button" onClick={() => setShow((v) => !v)} title={show ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-600">
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            {err && (
              <p className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-13 font-medium text-red-700">
                <AlertCircle size={15} className="shrink-0" /> {err}
              </p>
            )}
            <button type="submit" className="btn mt-1 min-h-[40px] w-full rounded-xl bg-gradient-to-r from-brand-600 to-teal-600 text-white shadow-[0_10px_24px_-10px_rgba(38,75,214,0.65)] hover:-translate-y-px hover:brightness-110 active:translate-y-0 disabled:hover:translate-y-0" disabled={busy}>
              {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <LogIn size={16} />}
              {busy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
          <p className="px-6 pb-4 pt-4 text-center text-11 text-ink-500">© {new Date().getFullYear()} Powered by <span className="font-semibold text-ink-700">Thangam Info tech</span></p>
        </div>
      </div>
    </div>
  );
}
