import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import AdminDashboard from './dashboard/AdminDashboard';
import ReceptionDashboard from './dashboard/ReceptionDashboard';

// Reception users get the Reception dashboard. An Admin can switch between both (?view=reception).
export default function Dashboard() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const isAdmin = user.role === 'Admin';
  const reception = isAdmin ? params.get('view') === 'reception' : user.role === 'Reception';

  const viewSwitch = isAdmin && (
    <div role="group" aria-label="Dashboard" className="flex rounded-lg bg-white/10 p-0.5 sm:ml-auto max-sm:mt-1 max-sm:w-full">
      {[['Admin', false], ['Reception', true]].map(([label, on]) => (
        <button key={label} type="button" aria-pressed={reception === on} onClick={() => setParams(on ? { view: 'reception' } : {})}
          className={`rounded-md px-3 py-1 text-13 font-semibold transition-colors max-sm:flex-1 ${reception === on ? 'bg-white text-ink-900' : 'text-white/85 hover:bg-white/10'}`}>{label}</button>
      ))}
    </div>
  );
  return reception
    ? <ReceptionDashboard viewSwitch={viewSwitch} />
    : <AdminDashboard title={isAdmin ? 'Admin Dashboard' : 'Dashboard'} viewSwitch={viewSwitch} />;
}
