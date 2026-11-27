import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, LifeBuoy } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { navigate } from '@/App';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

interface SupportMessage {
  id: string;
  author_id: string;
  is_admin: boolean;
  message: string;
  created_at: string;
}

interface SupportRequest {
  id: string;
  subject: string;
  status: string;
  created_at: string;
  submitted_username: string | null;
  submitted_email: string | null;
  problem_description: string | null;
  support_messages: SupportMessage[];
}

const activeStatuses = new Set(['new', 'in_progress', 'pending', 'under_review', 'unresolved']);
const characterCount = (value: string) => Array.from(value).length;

function displayStatus(status: string) {
  if (status === 'new' || status === 'pending') return 'Pending';
  if (status === 'in_progress' || status === 'under_review') return 'Under Review';
  if (status === 'unresolved') return 'Unresolved';
  return 'Resolved';
}

export function SupportPage() {
  const { profile } = useAuth();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [username, setUsername] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRequests = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    const { data, error: loadError } = await supabase.from('support_requests')
      .select('id, subject, status, created_at, submitted_username, submitted_email, problem_description, support_messages(id, author_id, is_admin, message, created_at)')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });
    if (loadError) {
      setError(`Support requests could not be loaded (${loadError.code ?? 'database error'}).`);
      setRequests([]);
    } else {
      setRequests((data ?? []) as SupportRequest[]);
    }
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    void loadRequests();
    const channel = supabase.channel(`support-requests-${profile.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'support_requests',
        filter: `user_id=eq.${profile.id}`,
      }, () => void loadRequests())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadRequests, profile]);

  const activeRequest = requests.find((request) => activeStatuses.has(request.status));

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (activeRequest) {
      setError('Your previous request is currently active. Please wait until it is resolved before submitting another request.');
      return;
    }
    if (characterCount(username.trim()) < 1 || characterCount(username.trim()) > 100) {
  setError('Username must be between 1 and 100 characters.');
  return;
}

  if (
  characterCount(emailAddress.trim()) < 5 ||
  characterCount(emailAddress.trim()) > 254 ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress.trim())
  ) {
  setError('Enter a valid email address.');
  return;
  }

  if (
  characterCount(problemDescription.trim()) < 30 ||
  characterCount(problemDescription.trim()) > 2000
  ) {
  setError('Problem description must be between 30 and 2000 characters.');
  return;
  }
    if (!profile) {
      setError('Your account could not be verified. Please sign in again.');
      return;
    }

    setBusy(true);
    const { error: submitError } = await supabase.rpc('submit_support_request', {
      p_submitted_username: username,
      p_submitted_email: emailAddress,
      p_problem_description: problemDescription,
    });
    if (submitError) {
      setError(submitError.message.includes('previous request is currently active')
        ? 'Your previous request is currently active. Please wait until it is resolved before submitting another request.'
        : `Your support request could not be submitted (${submitError.code ?? 'database error'}).`);
    } else {
      setUsername('');
      setEmailAddress('');
      setProblemDescription('');
      setNotice('Your support request has been submitted successfully. Please allow up to 24 hours for a response.');
      await loadRequests();
    }
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <button type="button" className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800" onClick={() => navigate('/dashboard')}>
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </button>
        <header className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100"><LifeBuoy className="h-5 w-5 text-emerald-800" /></span>
          <div>
            <h1 className="font-heading text-2xl font-bold text-slate-900">Support</h1>
            <p className="text-sm text-slate-600">Submit a request and review its status here.</p>
          </div>
        </header>

        <form noValidate onSubmit={(event) => void submitRequest(event)} className="card space-y-3 bg-white p-5 sm:p-6">
          <input
            required
            autoComplete="off"
            aria-label="Username"
            className="input-field"
            placeholder="Username"
            value={username}
            disabled={busy || !!activeRequest}
            onChange={(event) => setUsername(event.target.value)}
          />
          <input
            required
            type="email"
            autoComplete="off"
            aria-label="Email Address"
            className="input-field"
            placeholder="Email Address"
            value={emailAddress}
            disabled={busy || !!activeRequest}
            onChange={(event) => setEmailAddress(event.target.value)}
          />
          <textarea
            required
            autoComplete="off"
            aria-label="What Problem Are You Facing? Please Explain."
            className="input-field min-h-32 resize-y"
            placeholder="What Problem Are You Facing? Please Explain."
            value={problemDescription}
            disabled={busy || !!activeRequest}
            onChange={(event) => setProblemDescription(event.target.value)}
          />
          {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
          {activeRequest && (
            <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Your previous request is currently active. Please wait until it is resolved before submitting another request.
            </p>
          )}
          <button type="submit" disabled={busy || loading || !!activeRequest} className="btn-primary bg-emerald-700 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? 'Submitting…' : 'Submit Request'}
          </button>
        </form>

        <section className="space-y-3" aria-labelledby="support-history-heading">
          <h2 id="support-history-heading" className="font-heading text-lg font-bold text-slate-900">Request history</h2>
          {loading && <p role="status" className="card p-4 text-sm text-slate-600">Loading support requests…</p>}
          {!loading && requests.length === 0 && <p className="card p-4 text-sm text-slate-600">No support requests yet.</p>}
          {requests.map((request) => (
            <article key={request.id} className="card space-y-3 p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{request.submitted_username || 'Support request'}</p>
                  {request.submitted_email && <p className="text-sm text-slate-600">{request.submitted_email}</p>}
                  <time className="text-xs text-slate-500">{new Date(request.created_at).toLocaleString()}</time>
                </div>
                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{displayStatus(request.status)}</span>
              </header>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                {request.problem_description || request.support_messages.find((message) => !message.is_admin)?.message || request.subject}
              </p>
              {request.support_messages.filter((message) => message.is_admin).map((message) => (
                <div key={message.id} className="rounded-lg bg-emerald-50 p-3">
                  <p className="text-xs font-semibold text-slate-600">Support reply · {new Date(message.created_at).toLocaleString()}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{message.message}</p>
                </div>
              ))}
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
