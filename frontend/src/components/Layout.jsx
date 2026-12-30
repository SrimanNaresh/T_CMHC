// App shell: a navy-to-green header band (logo, clinic name, status, user menu) with the menu as a white bar
// floating over its lower edge, whose groups open dropdown panels; or a white header with a navy menu on the left, and a Menu button on phones.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, LogOut, AlertTriangle, LayoutGrid, X, LayoutDashboard, Menu, Mic, Search, Square } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { DASHBOARD, MENU, TONES, canSee } from '../lib/menu';
import { canSpeak, useSpeech } from '../lib/speech';
import { useToast } from './ui';

// The page you are on, in the top menu and the left menu alike.
const ACTIVE = 'bg-gradient-to-r from-brand-600 to-teal-600 text-white shadow-[0_4px_12px_-4px_rgba(31,59,176,0.55)]';

function useMenu() {
  const { screens } = useAuth();
  return MENU.map((g) => ({ ...g, items: g.items.filter((i) => canSee(screens, i.key)) })).filter((g) => g.items.length);
}

function UserMenu({ dark }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const initials = (user.fullName || user.userName || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  useEffect(() => {
    const off = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account menu" className={`flex items-center gap-2 rounded-xl py-0.5 pl-0.5 pr-0.5 transition-colors sm:pr-2 ${dark ? 'hover:bg-white/10' : 'hover:bg-ink-100'}`}>
        <div className={`flex h-8 w-8 items-center justify-center rounded-full bg-brand-gradient text-12 font-bold text-white shadow-sm ring-2 ${dark ? 'ring-white/40' : 'ring-white'}`}>{initials}</div>
        <span className="hidden text-left sm:block">
          <span className={`block max-w-[9rem] truncate text-13 font-semibold leading-tight ${dark ? 'text-white' : 'text-ink-900'}`}>{user.userName}</span>
          <span className={`block text-11 leading-tight ${dark ? 'text-white/75' : 'text-ink-500'}`}>{user.role}</span>
        </span>
        <ChevronDown size={14} className={`hidden sm:block ${dark ? 'text-white/75' : 'text-ink-400'}`} />
      </button>
      {open && (
        <div className="menu-drop absolute right-0 z-30 mt-2 w-44 rounded-xl border border-ink-100 bg-white py-1.5 shadow-elevated">
          <div className="border-b border-ink-100 px-3.5 pb-1.5 pt-0.5">
            <p className="truncate text-13 font-semibold text-ink-800">{user.fullName || user.userName}</p>
            <p className="text-11 text-ink-400">{user.role}</p>
          </div>
          <button onClick={logout} className="flex w-full items-center gap-2 px-3.5 py-2 text-sm text-red-600 transition-colors hover:bg-red-50">
            <LogOut size={15} /> Logout
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Desktop menu bar ---------- */
function DropdownPanel({ group, rect, panelRef, onNavigate }) {
  const tone = TONES[group.tone];
  const w = Math.min(256, window.innerWidth - 16);
  const left = Math.min(Math.max(rect.left + (rect.width - w) / 2, 8), window.innerWidth - w - 8); // centred under its button
  return createPortal(
    <div ref={panelRef} style={{ position: 'fixed', top: rect.bottom + 9, left, width: w }}
      className="menu-drop z-50 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-elevated">
      <div className={`h-0.5 bg-gradient-to-r ${tone.grad}`} />
      <div className="p-1">
        {group.items.map((i, n) => {
          const Icon = i.icon;
          return (
            <NavLink key={i.key} to={i.path} onClick={onNavigate} style={{ animationDelay: `${40 + n * 35}ms` }}
              className={({ isActive }) => `menu-item-in nav-item group flex items-center gap-2.5 whitespace-nowrap rounded-lg px-1.5 py-[3px] text-sm font-semibold transition-colors ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-900 hover:bg-brand-50 hover:text-brand-700'}`}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tone.chip}`}><Icon size={14} className="nav-icon" /></span>
              <span className="flex-1">{i.label}</span>
              <ChevronRight size={14} strokeWidth={2.5} className="text-ink-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-500" />
            </NavLink>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}

function MenuBar() {
  const { pathname } = useLocation();
  const menu = useMenu();
  const [open, setOpen] = useState(null); // { group, rect }
  const barRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => setOpen(null), [pathname]);
  useEffect(() => {
    const off = (e) => {
      if (barRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setOpen(null);
    };
    const close = () => setOpen(null);
    document.addEventListener('mousedown', off);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', off); window.removeEventListener('resize', close); };
  }, []);

  // The blue-green highlight is one element that glides from section to section.
  const activeId = pathname === '/' ? 'dashboard' : menu.find((g) => g.items.some((i) => i.path === pathname))?.group;
  const [spot, setSpot] = useState(null); // { left, width } of the active section
  useLayoutEffect(() => {
    const measure = () => {
      const el = barRef.current?.querySelector('[data-active="true"]');
      setSpot(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure); // text size, web font or the sections change
    ro.observe(barRef.current);
    return () => ro.disconnect();
  }, [activeId, menu.length]);

  const btn = (active, isOpen) => `nav-item relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full py-1 pl-1.5 pr-3.5 text-sm font-semibold transition-colors duration-300 ${active ? 'text-white' : isOpen ? 'bg-brand-50 text-brand-800' : 'text-ink-800 hover:bg-ink-50 hover:text-brand-800'}`;
  const tile = (active, tone) => `grid h-7 w-7 shrink-0 place-items-center rounded-full transition-colors duration-300 ${active ? 'bg-white text-brand-700' : tone.chip}`;

  return (
    <nav ref={barRef} onScroll={() => setOpen(null)} className="nav-bar-in no-scrollbar relative mx-auto hidden w-fit max-w-[calc(100%-3rem)] items-center gap-1.5 overflow-x-auto rounded-full bg-white p-1 shadow-[0_10px_24px_-10px_rgba(15,23,42,0.35)] ring-1 ring-ink-900/5 lg:flex">
      {spot && (
        <span aria-hidden="true" style={{ width: spot.width, transform: `translateX(${spot.left}px)` }} className={`nav-glide absolute bottom-1 left-0 top-1 overflow-hidden rounded-full ${ACTIVE}`}>
          <span key={activeId} className="nav-shine absolute inset-y-0 left-0 w-1/3" />
        </span>
      )}
      <NavLink to="/" end data-active={activeId === 'dashboard'} className={({ isActive }) => btn(isActive, false)}>
        {({ isActive }) => (<><span className={tile(isActive, TONES.brand)}><LayoutDashboard size={14} className="nav-icon" /></span>Dashboard</>)}
      </NavLink>
      {menu.map((g) => {
        const active = g.items.some((i) => i.path === pathname);
        const isOpen = open?.group.group === g.group;
        const Icon = g.icon;
        return (
          <button key={g.group} data-active={active} aria-expanded={isOpen} className={btn(active, isOpen)}
            onClick={(e) => setOpen(isOpen ? null : { group: g, rect: e.currentTarget.getBoundingClientRect() })}>
            <span className={tile(active, TONES[g.tone])}><Icon size={14} className="nav-icon" /></span>
            {g.group}
            <ChevronDown size={13} className={`${active ? 'text-white/80' : 'text-ink-400'} transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        );
      })}
      {open && <DropdownPanel group={open.group} rect={open.rect} panelRef={panelRef} onNavigate={() => setOpen(null)} />}
    </nav>
  );
}

/* ---------- Desktop left-side menu (the header's ☰ button moves the menu here and back) ---------- */
function Highlight({ text, query }) {
  const i = query ? text.toLowerCase().indexOf(query) : -1;
  if (i < 0) return text;
  return (<>{text.slice(0, i)}<mark className="rounded-sm bg-amber-200/70 px-px text-inherit">{text.slice(i, i + query.length)}</mark>{text.slice(i + query.length)}</>);
}

const SIDE_ICON = 'grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors';

function SideGroup({ g, pathname }) {
  const active = g.items.some((i) => i.path === pathname);
  const [open, setOpen] = useState(active);
  useEffect(() => { if (active) setOpen(true); }, [active]);
  const Icon = g.icon;
  const row = `flex w-full items-center rounded-xl px-2 py-1 text-sm font-medium transition-colors ${active ? 'bg-white/10 text-white' : 'text-white/80 hover:bg-white/[0.07] hover:text-white'}`;
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${row} justify-between`}>
        <span className="flex items-center gap-2.5"><span className={`${SIDE_ICON} ${active ? 'bg-teal-400/20 text-teal-300' : 'bg-white/[0.08] text-white/80'}`}><Icon size={16} /></span>{g.group}</span>
        <ChevronRight size={15} className={`text-white/60 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="ml-[1.4rem] mt-1 animate-slide-in space-y-0.5 border-l border-white/15 pb-1 pl-3">
          {g.items.map((i) => (
            <NavLink key={i.key} to={i.path}
              className={({ isActive }) => `relative block rounded-lg px-3 py-1.5 text-13 transition-colors ${isActive ? `font-semibold ${ACTIVE}` : 'text-white/75 hover:bg-white/[0.07] hover:text-white'}`}>
              {i.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

// Search box on top lists matching screens; ↑ / ↓ pick one, Enter opens it, Esc clears.
function SideNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const menu = useMenu();
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState(0);
  const q = query.trim().toLowerCase();
  const results = useMemo(() => (q ? menu.flatMap((g) => g.items.map((i) => ({ ...i, title: `${g.group} › ${i.label}` })))
    .filter((i) => i.title.toLowerCase().includes(q)) : []), [menu, q]);
  useEffect(() => setPick(0), [q]);
  const go = (to) => { setQuery(''); navigate(to); };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPick((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPick((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && results[pick]) { e.preventDefault(); go(results[pick].path); }
    else if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur(); }
  };
  const dashActive = pathname === '/';

  return (
    <aside className="no-print hidden w-56 shrink-0 flex-col bg-[linear-gradient(180deg,#15234f_0%,#12304f_55%,#0f4247_100%)] shadow-[4px_0_16px_-8px_rgba(15,23,42,0.35)] lg:flex">
      <div className="shrink-0 px-2.5 pb-1.5 pt-2.5">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-white/50" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Search menu..." aria-label="Search menu"
            className="w-full rounded-lg border border-white/15 bg-white/10 py-1.5 pl-8 pr-7 text-13 text-white placeholder-white/60 outline-none transition-colors focus:border-teal-300/60 focus:bg-white/15" />
          {query && (
            <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-white/50 hover:text-white"><X size={13} /></button>
          )}
        </div>
      </div>
      {q ? (
        <nav className="no-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-1">
          {results.length === 0 && <p className="px-3 py-2 text-13 text-white/50">No matching screens.</p>}
          {results.map((r, i) => {
            const Icon = r.icon;
            return (
              <button key={r.key} onClick={() => go(r.path)} onMouseEnter={() => setPick(i)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-13 transition-colors ${i === pick ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white'} ${pathname === r.path ? 'font-semibold' : ''}`}>
                <Icon size={15} className="shrink-0 text-white/50" />
                <span className="min-w-0"><Highlight text={r.title} query={q} /></span>
              </button>
            );
          })}
        </nav>
      ) : (
        <nav className="no-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-1">
          <NavLink to="/" end className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-sm font-medium transition-colors ${dashActive ? `font-semibold ${ACTIVE}` : 'text-white/80 hover:bg-white/[0.07] hover:text-white'}`}>
            <span className={`${SIDE_ICON} ${dashActive ? 'bg-white/20' : 'bg-white/[0.08]'}`}><LayoutDashboard size={16} /></span>Dashboard
          </NavLink>
          {menu.map((g) => <SideGroup key={g.group} g={g} pathname={pathname} />)}
        </nav>
      )}
      <p className="shrink-0 border-t border-white/10 px-3 py-2 text-center text-11 leading-snug text-white/65">© {new Date().getFullYear()} Powered by<br /><span className="font-semibold text-white/85">Thangam Info tech</span></p>
    </aside>
  );
}

/* ---------- Phone / tablet: Menu button bottom-right, opening every screen, with section filters on the right ---------- */
// What was typed or said, against "Section Screen name". Spaces and hyphens do not matter ("check in" finds
// Check-in), nor does the order of the words.
const HOME = { group: 'Home', tone: 'brand', items: [DASHBOARD] };
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const joined = (t) => plain(t).replace(/ /g, '');
const matches = (text, q) => joined(text).includes(joined(q)) || plain(q).split(' ').every((w) => joined(text).includes(w));
// Speech: drop the words around the name ("open the booking screen") and fix a name the service mishears.
const spoken = (t) => {
  const said = plain(t).replace(/\b(career|carrier)\b/g, 'courier');
  return said.replace(/\b(please|open|show|find|search|go to|the|me|for|screens?|menu|page)\b/g, ' ').replace(/ +/g, ' ').trim() || said;
};

function MenuRow({ item, tone, query, n, onNavigate }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.path} onClick={onNavigate} style={{ animationDelay: `${n * 30}ms` }}
      className={({ isActive }) => `menu-item-in flex min-w-0 items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-800 hover:bg-ink-50 active:bg-ink-100'}`}>
      {({ isActive }) => (<>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tone.chip}`}><Icon size={16} /></span>
        <span className={`min-w-0 flex-1 truncate text-14 max-[359px]:text-13 ${isActive ? 'font-bold' : 'font-semibold'}`}><Highlight text={item.label} query={query} /></span>
        {isActive ? <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" /> : <ChevronRight size={14} className="shrink-0 text-ink-300 max-[359px]:hidden" />}
      </>)}
    </NavLink>
  );
}

function MobileMenu() {
  const menu = useMenu();
  const { user, clinic } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState(null); // the section picked on the right; null = all of them
  // Voice search: the list filters while you speak and listening ends after one phrase.
  const toast = useToast();
  const muted = useRef(true); // typing, clearing or closing the menu drops speech that is still on its way
  const speech = useSpeech({
    lang: 'en-IN', // the screen names are in English
    onProblem: (m) => { if (!muted.current) toast(m, 'error'); },
    onText: (said) => {
      if (muted.current) return;
      muted.current = true;
      setQuery(spoken(said));
      speech.stop();
    },
  });
  const speak = () => { muted.current = false; setQuery(''); speech.start(); };
  const type = (text) => { muted.current = true; speech.stop(); setQuery(text); };
  const hearing = speech.listening && !muted.current;
  const text = hearing ? spoken(speech.heard) : query;
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) { type(''); setSection(null); return undefined; }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const q = text.trim().toLowerCase();
  // Every section shows until one is picked; search looks through them all, by screen name or section name.
  const shown = (q ? [HOME, ...menu] : menu)
    .filter((g) => q || !section || g.group === section)
    .map((g) => ({ ...g, items: q ? g.items.filter((i) => matches(`${g.group} ${i.label}`, q)) : g.items }))
    .filter((g) => g.items.length);
  const pickSection = (name) => { type(''); setSection(name === section ? null : name); };
  const openFirst = (e) => {
    if (e.key !== 'Enter' || !q || !shown.length) return;
    setOpen(false);
    navigate(shown[0].items[0].path);
  };
  return (
    <div className="no-print lg:hidden">
      {open && (
        <div className="menu-fade fixed inset-0 z-40 bg-ink-900/50 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Main menu"
            className="menu-pop absolute bottom-20 right-3 flex max-h-[calc(100dvh-6rem)] w-[min(24rem,calc(100vw-1.5rem))] origin-bottom-right flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.55)]">
            {/* Header in the app band's colours: who is signed in, and the way back to the Dashboard. */}
            <div className="relative flex shrink-0 items-center gap-2.5 overflow-hidden bg-[linear-gradient(100deg,#15234f_0%,#1d3c8f_48%,#0d8378_100%)] px-3 py-2.5">
              <span aria-hidden="true" className="absolute -right-8 -top-16 h-32 w-32 rounded-full border-[16px] border-white/[0.07]" />
              <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1 shadow-sm">
                <img src={clinic.Logo || '/logo.svg'} alt="" className="h-full w-full object-contain" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-14 font-bold leading-tight text-white">{user.fullName || user.userName}</span>
                <span className="block truncate text-11 leading-tight text-teal-200">{user.role}</span>
              </span>
              <NavLink to="/" end onClick={() => setOpen(false)}
                className={({ isActive }) => `relative flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-12 font-semibold transition-colors ${isActive ? 'bg-white text-brand-700 shadow-sm' : 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25'}`}>
                <LayoutDashboard size={14} /> Dashboard
              </NavLink>
            </div>
            {/* Screens on the left, section filters on the right. The height stays put when filtering. */}
            <div className="flex h-[23rem] min-h-0 shrink">
              <div key={q ? 'search' : section || 'all'} className="fit-scroll min-w-0 flex-1 overflow-y-auto px-2 pb-2">
                {shown.map((g) => (
                  <section key={g.group}>
                    <h3 className={`sticky top-0 z-10 flex items-center gap-2 bg-white px-2 pb-1 pt-2 text-12 font-bold ${TONES[g.tone].text}`}>
                      {g.group}<span className="h-px flex-1 bg-ink-100" />
                    </h3>
                    {g.items.map((i, n) => <MenuRow key={i.key} item={i} tone={TONES[g.tone]} query={q} n={n} onNavigate={() => setOpen(false)} />)}
                  </section>
                ))}
                {shown.length === 0 && (
                  <div className="flex flex-col items-center px-4 py-8 text-center">
                    <Search size={20} className="mb-2 text-ink-300" />
                    <p className="text-13 font-medium text-ink-600">No screens match your search</p>
                    <button type="button" onClick={() => type('')} className="mt-2 text-12 font-semibold text-brand-700">Clear search</button>
                  </div>
                )}
              </div>
              <div className="no-scrollbar flex w-[5.4rem] shrink-0 flex-col gap-1 overflow-y-auto border-l border-ink-100 bg-ink-50 p-1.5">
                {[{ group: 'All', icon: LayoutGrid, tone: 'brand' }, ...menu].map((g) => {
                  const Icon = g.icon;
                  const on = !q && g.group === (section || 'All');
                  return (
                    <button key={g.group} type="button" aria-pressed={on} onClick={() => pickSection(g.group === 'All' ? null : g.group)}
                      className={`flex min-h-[2.1rem] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-11 leading-tight font-semibold transition-colors ${on ? `bg-gradient-to-br text-white shadow-sm ${TONES[g.tone].grad}` : 'text-ink-600 hover:bg-white'}`}>
                      <Icon size={17} className={on ? '' : TONES[g.tone].text} />{g.group}
                    </button>
                  );
                })}
              </div>
            </div>
            {/* Search at the bottom, within thumb reach: type, or tap the microphone and say a screen name. */}
            <div className="shrink-0 border-t border-ink-100 bg-ink-50/70 p-2">
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                {/* 16px text so phones don't zoom in when the box is tapped. */}
                <input value={text} onChange={(e) => type(e.target.value)} onKeyDown={openFirst} placeholder={hearing ? 'Listening… say a screen' : 'Search screens'} aria-label="Search screens"
                  enterKeyHint="go" style={{ fontSize: 16, lineHeight: '20px' }}
                  className={`h-10 w-full rounded-full border bg-white py-0 pl-9 text-ink-800 outline-none transition-colors ${canSpeak ? 'pr-[4.4rem]' : 'pr-9'} ${hearing ? 'border-red-300 placeholder-red-600 ring-2 ring-red-100' : 'border-ink-200 placeholder-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100/70'}`} />
                {text && !hearing && (
                  <button type="button" onClick={() => type('')} aria-label="Clear search" className={`absolute ${canSpeak ? 'right-10' : 'right-2'} top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-400 hover:text-ink-700`}><X size={14} /></button>
                )}
                {canSpeak && (
                  <button type="button" onClick={hearing ? speech.stop : speak} aria-pressed={hearing} aria-label={hearing ? 'Stop listening' : 'Search by voice'}
                    className={`absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-white transition-colors ${hearing ? 'bg-red-600' : 'bg-brand-gradient'}`}>
                    {hearing && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-red-500 motion-safe:animate-ping" style={{ opacity: 0.35 }} />}
                    {hearing ? <Square size={12} fill="currentColor" className="relative" /> : <Mic size={16} />}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'}
        className="fixed bottom-4 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-brand-gradient text-white shadow-glow">
        {!open && <span className="fab-halo absolute inset-0 rounded-full bg-brand-500" />}
        {open ? <X size={20} className="relative" /> : <LayoutGrid size={20} className="relative" />}
      </button>
    </div>
  );
}

export default function Layout() {
  const { clinic, validity } = useAuth();
  const daysLeft = validity?.DaysLeft;
  // Desktop: the ☰ button moves the menu between the top bar and a left-side column (remembered in this browser).
  const [navSide, setNavSide] = useState(() => {
    try { return localStorage.getItem('cmhc-nav-side') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('cmhc-nav-side', navSide ? '1' : '0'); } catch { /* not stored */ }
  }, [navSide]);
  const toggleSide = () => setNavSide((v) => !v);
  const dark = !navSide; // menu on top: the navy-to-green header band
  return (
    <div className="flex h-full flex-col">
      <div className="no-print sticky top-0 z-20">
        <div className="relative">
        {/* The band ends halfway behind the menu bar, so the bar floats over its edge. */}
        {dark && (
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-full overflow-hidden bg-[linear-gradient(100deg,#15234f_0%,#1d3c8f_48%,#0d8378_100%)] lg:h-[calc(100%-1.25rem)]">
            <span className="absolute -right-10 -top-28 h-56 w-56 rounded-full border-[26px] border-white/[0.06]" />
            <span className="absolute -top-16 left-[42%] h-44 w-44 rounded-full border-[20px] border-white/[0.05]" />
          </span>
        )}
        <header className={`relative z-10 flex items-center gap-3 px-4 pb-1 pt-1.5 lg:px-6 ${dark ? 'lg:pb-1.5' : 'border-b border-ink-100 bg-white'}`}>
          {!dark && <span aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-[3px] bg-gradient-to-r from-brand-600 via-sky-500 to-teal-500" />}
          {/* Product name, ahead of the menu button; the clinic's own logo and name follow it.
              With the menu on the left, it is the full "T-Ayush Nalam" and fills exactly the menu's width (w-56, as in SideNav). */}
          <span className={`shrink-0 whitespace-nowrap font-display text-base font-bold leading-tight sm:px-1 sm:text-2xl sm:tracking-wider ${navSide ? 'text-brand-600 lg:-mb-[calc(0.25rem+1px)] lg:-ml-6 lg:-mt-1.5 lg:grid lg:pt-[3px] lg:w-56 lg:place-content-center lg:self-stretch lg:bg-[#15234f] lg:!px-0 lg:!text-[1.6rem] lg:!leading-none lg:!text-white lg:!tracking-[0.02em]' : 'text-white'}`}><span>T-<span className={navSide ? 'text-teal-500 lg:text-teal-300' : 'text-teal-300'}>Ayush</span>{navSide && <span className="hidden lg:inline"> Nalam</span>}</span></span>
          <span className={`h-5 w-px shrink-0 ${navSide ? 'bg-ink-200 lg:hidden' : 'bg-white/30'}`} />
          <button onClick={toggleSide} aria-label="Toggle menu" title={navSide ? 'Move menu to the top' : 'Move menu to the left'}
            className={`hidden rounded-lg border p-1 transition-colors lg:block ${dark ? 'border-white/25 bg-white/10 text-white hover:bg-white/20' : 'border-ink-200 text-ink-600 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700'}`}>
            <Menu size={18} />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 shadow-sm ring-1 ring-ink-100">
              <img src={clinic.Logo || '/logo.svg'} alt="" className="h-full w-full object-contain" />
            </span>
            <div className="min-w-0 whitespace-nowrap">
              <p className={`truncate font-display text-[min(1rem,calc(5.2vw-8.4px))] font-bold leading-tight ${dark ? 'text-white' : 'text-brand-800'}`}>CARE MULTISPECIALITY</p>
              <p className={`truncate text-9 font-semibold leading-tight sm:text-10 sm:tracking-[0.2em] ${dark ? 'text-teal-200' : 'text-teal-600'}`}>HOMOEOPATHY CLINIC</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-11 font-semibold sm:flex ${dark ? 'bg-white/15 text-white' : 'bg-emerald-50 text-emerald-700'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${dark ? 'bg-emerald-300' : 'bg-emerald-500'}`} /> Connected
            </div>
            <span className={`hidden h-6 w-px sm:block ${dark ? 'bg-white/25' : 'bg-ink-200'}`} />
            <UserMenu dark={dark} />
          </div>
        </header>
        {!navSide && <MenuBar />}
        </div>
        {daysLeft != null && daysLeft <= 15 && (
          <div className={`flex items-center gap-2 px-4 py-1.5 text-13 lg:px-6 ${daysLeft < 0 ? 'bg-red-600 text-white' : 'border-b border-amber-200 bg-amber-50 text-amber-800'}`}>
            <AlertTriangle size={15} />
            {daysLeft < 0 ? 'Software validity has expired. Only Admin can log in — please renew under Settings › Subscription.'
              : `Software validity (${validity.PlanName}) ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`}
          </div>
        )}
      </div>
      <MobileMenu />
      <div className="flex min-h-0 flex-1">
        {navSide && <SideNav />}
        <main className="min-w-0 flex-1 overflow-y-auto px-4 pb-20 pt-3 lg:px-6 lg:pb-4">
          <div className="w-full animate-fade-in"><Outlet /></div>
        </main>
      </div>
    </div>
  );
}
