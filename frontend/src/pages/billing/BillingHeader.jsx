import { NavLink } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { MENU, canSee } from '../../lib/menu';
import { PageHeader } from '../../components/ui';

const ITEMS = MENU.find((g) => g.group === 'Billing').items;

// Header of the Billing screens with a tab for each one the user may open.
export default function BillingHeader({ title, subtitle, icon }) {
  const { screens } = useAuth();
  return (
    <PageHeader title={title} subtitle={subtitle} icon={icon} actions={(
      <nav aria-label="Billing" className="flex w-full rounded-xl border border-ink-200 bg-ink-50 p-1 sm:w-auto">
        {ITEMS.filter((i) => canSee(screens, i.key)).map((i) => (
          <NavLink key={i.key} to={i.path}
            className={({ isActive }) => `flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-1.5 text-13 font-semibold transition-colors ${isActive ? 'bg-gradient-to-b from-brand-900 to-teal-800 text-white shadow-sm' : 'text-ink-600 hover:bg-white hover:text-brand-800'}`}>
            <i.icon size={15} /> {i.label}
          </NavLink>
        ))}
      </nav>
    )} />
  );
}
