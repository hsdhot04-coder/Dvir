import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, ShieldAlert, Truck, Wrench } from 'lucide-react';
import type { Role } from '../types';
import { branding, roleTheme } from '../config/branding';
import { DEMO_PASSWORD } from '../services/api';
import { useDemo } from '../store/DemoContext';
import { Button, Card } from '../components/ui';
import { Footer } from '../components/Footer';

const defaultNames: Record<Role, string> = {
  driver: 'John Driver',
  mechanic: 'Mike Mechanic',
  manager: 'Sarah Manager',
};

export function LoginPage() {
  const [role, setRole] = useState<Role | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { access } = useDemo();
  const navigate = useNavigate();

  const pickRole = (r: Role) => {
    setRole(r);
    setName(defaultNames[r]);
    setPassword('');
    setError('');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // DEMO AUTHENTICATION ONLY — production sign-in is handled by
    // AccessCore (/api/v1/access) and never by a hard-coded password.
    if (password !== DEMO_PASSWORD) {
      setError(`Demo password: ${DEMO_PASSWORD}`);
      return;
    }
    const userName = name.trim() || defaultNames[role!];
    access.login(role!, userName);
    navigate(`/${role}`);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-slate-50 to-slate-200">
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-green-600 text-white shadow-lg">
            <Truck size={34} />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            {branding.appName}
          </h1>
          <p className="mt-1 text-slate-500">{branding.tagline}</p>
          <p className="mt-3 inline-block rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold tracking-wide text-amber-700">
            DEMO APPLICATION — FOR PRESENTATION PURPOSES ONLY
          </p>
        </div>

        {!role ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="flex flex-col items-center gap-3 p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-green-100 text-green-700">
                  <Truck size={30} />
                </div>
                <div>
                  <div className="text-lg font-bold text-slate-900">Driver</div>
                  <p className="mt-1 text-sm text-slate-500">
                    Complete vehicle inspections and report defects.
                  </p>
                </div>
                <div style={roleTheme('driver')} className="mt-2 w-full">
                  <Button className="w-full" onClick={() => pickRole('driver')}>
                    Continue as Driver
                  </Button>
                </div>
              </Card>

              <Card className="flex flex-col items-center gap-3 p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
                  <Wrench size={30} />
                </div>
                <div>
                  <div className="text-lg font-bold text-slate-900">Mechanic</div>
                  <p className="mt-1 text-sm text-slate-500">
                    Review DVIRs and complete maintenance work orders.
                  </p>
                </div>
                <div style={roleTheme('mechanic')} className="mt-2 w-full">
                  <Button className="w-full" onClick={() => pickRole('mechanic')}>
                    Continue as Mechanic
                  </Button>
                </div>
              </Card>
            </div>

            {branding.modules.managerPreview && (
              <button
                onClick={() => pickRole('manager')}
                className="mx-auto mt-5 flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-violet-700 hover:bg-violet-50"
              >
                <BarChart3 size={17} /> Manager preview →
              </button>
            )}
          </>
        ) : (
          <div style={roleTheme(role)} className="mx-auto w-full max-w-sm">
            <Card className="p-6">
              <h2 className="mb-1 text-lg font-bold capitalize text-slate-900">
                {branding.roles[role].label} sign in
              </h2>
              <p className="mb-4 text-sm text-slate-500">
                Any demo name works. Password is{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">demo</code>.
              </p>
              <form onSubmit={submit} className="space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">
                    Name / Demo User
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
                    placeholder={defaultNames[role]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError('');
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
                    placeholder="demo"
                    autoFocus
                  />
                  {error && (
                    <p className="mt-1.5 text-sm font-semibold text-red-600">{error}</p>
                  )}
                </div>
                <Button type="submit" className="w-full">
                  Sign in
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="w-full"
                  onClick={() => setRole(null)}
                >
                  Back
                </Button>
              </form>
            </Card>
          </div>
        )}

        <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-xs text-slate-400">
          <ShieldAlert size={14} /> Demo mode — not for production use. All data is fictional.
        </p>
        <Footer />
      </main>
    </div>
  );
}
