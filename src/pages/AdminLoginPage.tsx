import { FormEvent, useState } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { navigate } from '@/App';
import { supabase } from '@/lib/supabase';

export function AdminLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

 const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');

    try {
      const { data, error: invokeError } =
        await supabase.functions.invoke<{
          success?: boolean;
          user?: {
            id: string;
            email: string;
            username: string;
          };
          session?: {
            access_token: string;
            refresh_token: string;
          };
          error?: string;
        }>('admin-auth', {
          body: {
            username: username.trim(),
            password,
          },
        });

      if (
        invokeError ||
        data?.error ||
        !data?.success ||
        !data?.session?.access_token ||
        !data?.session?.refresh_token
      ) {
        setError(
          data?.error ??
          invokeError?.message ??
          'Administrator sign-in failed.'
        );
        return;
      }

      const { error: sessionError } =
        await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });

      if (sessionError) {
        setError('The administrator session could not be established.');
        return;
      }

      setPassword('');
      navigate('/admin/dashboard');
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Administrator sign-in failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-sm">
        <div className="flex items-center justify-center mb-6">
          <span className="w-12 h-12 rounded-lg bg-emerald-700 flex items-center justify-center">
            <ShieldCheck className="w-6 h-6 text-white" />
          </span>
        </div>
        <h1 className="text-center text-2xl font-heading font-bold text-slate-900">Administrator Sign In</h1>
        <form onSubmit={signIn} className="card p-6 mt-6 space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            Username
            <input
              autoComplete="username"
              required
              className="input-field mt-1"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              autoComplete="current-password"
              required
              type="password"
              className="input-field mt-1"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <button type="submit" disabled={busy} className="btn-primary w-full inline-flex items-center justify-center gap-2 disabled:opacity-50">
            {busy && <LoaderCircle className="w-4 h-4 animate-spin" />}
            {busy ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </section>
    </main>
  );
}
