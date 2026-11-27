import { FormEvent, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type AdminSection = 'members' | 'support' | 'monitoring' | 'update';

interface MemberRow {
  id: string;
  full_name: string | null;
  mobile_number: string | null;
  registered_at: string;
  plan_name: string | null;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
  subscription_status: 'active' | 'inactive' | 'expired';
}

interface SupportMessage {
  id: string;
  author_id: string;
  is_admin: boolean;
  message: string;
  created_at: string;
}

interface SupportRequest {
  id: string;
  user_id: string;
  subject: string;
  mobile_number: string | null;
  submitted_username: string | null;
  submitted_email: string | null;
  problem_description: string | null;
  status: 'new' | 'in_progress' | 'resolved' | 'pending' | 'under_review' | 'unresolved';
  created_at: string;
  support_messages: SupportMessage[];
}

type SupportStatus = 'under_review' | 'unresolved' | 'resolved';

interface RegistrationUser {
  id: string;
  full_name: string;
  username: string | null;
  email_address: string | null;
  mobile_number: string | null;
  gender: string;
  district: string;
  state: string;
  registered_at: string;
  subscription_tier: string;
  is_premium: boolean;
}

interface SupportRequestDetails {
  id: string;
  user_id: string;
  submitted_username: string | null;
  submitted_email: string | null;
  problem_description: string | null;
  status: SupportRequest['status'];
  created_at: string;
  profile: {
    full_name: string;
    username: string | null;
    email_address: string | null;
    mobile_number: string | null;
    gender: string;
    district: string;
    state: string;
    created_at: string;
    subscription_tier: string;
    is_premium: boolean;
  } | null;
}

interface RequestUpdate {
  status: SupportStatus;
  status_message: string;
  custom_message: string | null;
  created_at: string;
}

interface MemberSummary {
  members: MemberRow[];
  total: number;
  active: number;
  inactive: number;
  expired: number;
  by_plan: Record<string, number>;
}

interface Metrics {
  checked_at: string;
  active_users_5m: number;
  registered_members: number;
  new_registrations_24h: number;
  active_subscriptions: number;
  learn_sets_24h: number;
  assignment_submissions_24h: number;
  mock_attempts_24h: number;
  support_new: number;
  application_errors_24h: number;
}

function statusLabel(status: SupportRequest['status']) {
  if (status === 'new' || status === 'pending') return 'Pending';
  if (status === 'in_progress' || status === 'under_review') return 'Under Review';
  if (status === 'unresolved') return 'Unresolved';
  return 'Resolved';
}

export function AdminOperationsPanel({ section }: { section: AdminSection }) {
  const [members, setMembers] = useState<MemberSummary | null>(null);
  const [registeredUsers, setRegisteredUsers] = useState<RegistrationUser[]>([]);
  const [registrationPage, setRegistrationPage] = useState(0);
  const [selectedRegistration, setSelectedRegistration] = useState<RegistrationUser | null>(null);
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [selectedRequestDetails, setSelectedRequestDetails] = useState<SupportRequestDetails | null>(null);
  const [requestUpdates, setRequestUpdates] = useState<RequestUpdate[]>([]);
  const [statusDrafts, setStatusDrafts] = useState<Record<string, SupportStatus | ''>>({});
  const [customMessageDrafts, setCustomMessageDrafts] = useState<Record<string, string>>({});
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [registrationLoading, setRegistrationLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadMembers = useCallback(async () => {
    setLoading(true);
    const { data, error: resultError } = await supabase.rpc('admin_member_summary');
    if (resultError) setError(`Member records could not be loaded (${resultError.code ?? 'database error'}).`);
    else setMembers(data as MemberSummary);
    setLoading(false);
  }, []);

  const loadRegisteredUsers = useCallback(async () => {
    setRegistrationLoading(true);
    const { data, error: resultError } = await supabase.rpc('admin_registered_users', {
      p_limit: 50,
      p_offset: registrationPage * 50,
    });
    if (resultError) {
      setError(`Registered users could not be loaded (${resultError.code ?? 'database error'}).`);
      setRegisteredUsers([]);
    } else {
      setRegisteredUsers((data ?? []) as RegistrationUser[]);
    }
    setRegistrationLoading(false);
  }, [registrationPage]);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    const { data, error: resultError } = await supabase.from('support_requests')
      .select('id, user_id, subject, mobile_number, submitted_username, submitted_email, problem_description, status, created_at, support_messages(id, author_id, is_admin, message, created_at)')
      .order('created_at', { ascending: false })
      .range(0, 199);
    if (resultError) setError(`Support requests could not be loaded (${resultError.code ?? 'database error'}).`);
    else setRequests((data ?? []) as SupportRequest[]);
    setLoading(false);
  }, []);

  const loadRequestDetails = async (requestId: string) => {
    setError('');
    setSelectedRequestId(requestId);
    setSelectedRequestDetails(null);
    setRequestUpdates([]);
    const [detailsResult, updatesResult] = await Promise.all([
      supabase.rpc('admin_support_request_details', { p_request_id: requestId }),
      supabase.from('user_notifications')
        .select('status, status_message, custom_message, created_at')
        .eq('request_id', requestId)
        .order('created_at', { ascending: false }),
    ]);
    if (detailsResult.error) {
      setError(`Request details could not be loaded (${detailsResult.error.code ?? 'database error'}).`);
      setSelectedRequestId(null);
      return;
    }
    setSelectedRequestDetails(detailsResult.data as SupportRequestDetails);
    if (updatesResult.error) {
      setError(`Request update history could not be loaded (${updatesResult.error.code ?? 'database error'}).`);
    } else {
      setRequestUpdates((updatesResult.data ?? []) as RequestUpdate[]);
    }
  };

  const loadMetrics = useCallback(async () => {
    const { data, error: resultError } = await supabase.rpc('admin_platform_metrics');
    if (resultError) setError(`Platform metrics could not be loaded (${resultError.code ?? 'database error'}).`);
    else setMetrics(data as Metrics);
  }, []);

  useEffect(() => {
    setError('');
    setNotice('');
    if (section === 'members') {
      void loadMembers();
      void loadRegisteredUsers();
    }
    if (section === 'support') {
      void loadRequests();
      const channel = supabase.channel('admin-support-requests')
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'support_requests',
        }, () => void loadRequests())
        .subscribe();
      return () => { void supabase.removeChannel(channel); };
    }
    if (section === 'monitoring') {
      void loadMetrics();
      const interval = window.setInterval(() => void loadMetrics(), 30000);
      return () => window.clearInterval(interval);
    }
  }, [loadMembers, loadMetrics, loadRegisteredUsers, loadRequests, section]);

  const updateStatus = async (event: FormEvent<HTMLFormElement>, request: SupportRequest) => {
    event.preventDefault();
    const status = statusDrafts[request.id];
    if (!status) {
      setError('Select a status before updating this request.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: updateError } = await supabase.rpc('update_support_request_status', {
      p_request_id: request.id,
      p_status: status,
      p_custom_message: customMessageDrafts[request.id] ?? '',
    });
    if (updateError) {
      setError(`Request status could not be changed (${updateError.code ?? 'database error'}).`);
    } else {
      setNotice('The status update and message were sent to the user.');
      setCustomMessageDrafts((current) => ({ ...current, [request.id]: '' }));
      await Promise.all([loadRequests(), loadRequestDetails(request.id)]);
    }
    setBusy(false);
  };

  const startUpdate = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error: invokeError } = await supabase.functions.invoke<{ status?: string; error?: string }>('platform-update', { body: { action: 'start' } });
    if (invokeError || data?.error) setError(data?.error ?? invokeError?.message ?? 'The update workflow could not be started.');
    else setNotice(data?.status ?? 'Update workflow accepted. Deployment is not confirmed until the health check passes.');
    setBusy(false);
  };

  return (
    <section className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {loading && <p role="status" className="card p-4 text-sm text-slate-600">Loading…</p>}

      {section === 'members' && members && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[['Total members', members.total], ['Active', members.active], ['Inactive', members.inactive], ['Expired', members.expired]].map(([label, value]) => (
              <div key={label} className="card p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value}</p></div>
            ))}
          </div>
          <section className="card p-4">
            <h2 className="font-heading font-bold text-slate-900">Members by plan</h2>
            <div className="mt-3 flex flex-wrap gap-2">{Object.entries(members.by_plan).map(([plan, count]) => <span key={plan} className="rounded-md bg-slate-100 px-2 py-1 text-sm">{plan}: {count}</span>)}</div>
          </section>
          <section className="card overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
              <div>
                <h2 className="font-heading font-bold text-slate-900">Registered users</h2>
                <p className="text-sm text-slate-500">Profile details from Supabase</p>
              </div>
              {registrationLoading && <span role="status" className="text-sm text-slate-500">Loading…</span>}
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100">
                <tr>
                  <th className="p-3">Username / Full Name</th><th className="p-3">Email Address</th><th className="p-3">Mobile Number</th>
                  <th className="p-3">Gender</th><th className="p-3">District</th><th className="p-3">State</th><th className="p-3">Registration Date</th><th className="p-3">View</th>
                </tr>
              </thead>
              <tbody>
                {registeredUsers.map((user) => (
                  <tr key={user.id} className="border-t">
                    <td className="p-3">{user.username || '—'}{user.full_name ? ` / ${user.full_name}` : ''}</td>
                    <td className="p-3">{user.email_address || 'Not provided'}</td>
                    <td className="p-3">{user.mobile_number || 'Not provided'}</td>
                    <td className="p-3">{user.gender || '—'}</td>
                    <td className="p-3">{user.district || '—'}</td>
                    <td className="p-3">{user.state || '—'}</td>
                    <td className="p-3">{new Date(user.registered_at).toLocaleString()}</td>
                    <td className="p-3"><button type="button" onClick={() => setSelectedRegistration(user)} className="font-semibold text-teal-700 hover:underline">View</button></td>
                  </tr>
                ))}
                {!registrationLoading && registeredUsers.length === 0 && (
                  <tr><td colSpan={8} className="p-4 text-slate-500">No registered users on this page.</td></tr>
                )}
              </tbody>
            </table>
            <div className="flex justify-between gap-3 p-4">
              <button type="button" disabled={registrationPage === 0 || registrationLoading} onClick={() => setRegistrationPage((page) => page - 1)} className="btn-secondary disabled:opacity-40">Previous</button>
              <span className="self-center text-xs text-slate-500">Page {registrationPage + 1}</span>
              <button type="button" disabled={registeredUsers.length < 50 || registrationLoading} onClick={() => setRegistrationPage((page) => page + 1)} className="btn-secondary disabled:opacity-40">Next</button>
            </div>
          </section>
          {selectedRegistration && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelectedRegistration(null);
            }}>
              <section role="dialog" aria-modal="true" aria-labelledby="registration-details-heading" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
                <div className="flex items-start justify-between gap-4">
                  <h2 id="registration-details-heading" className="font-heading text-xl font-bold text-slate-900">Registered user details</h2>
                  <button type="button" onClick={() => setSelectedRegistration(null)} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Close</button>
                </div>
                <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                  {[
                    ['User ID', selectedRegistration.id],
                    ['Full Name', selectedRegistration.full_name || 'Not provided'],
                    ['Username', selectedRegistration.username || 'Not provided'],
                    ['Email Address', selectedRegistration.email_address || 'Not provided'],
                    ['Mobile Number', selectedRegistration.mobile_number || 'Not provided'],
                    ['Gender', selectedRegistration.gender || 'Not provided'],
                    ['District', selectedRegistration.district || 'Not provided'],
                    ['State', selectedRegistration.state || 'Not provided'],
                    ['Registration Date and Time', new Date(selectedRegistration.registered_at).toLocaleString()],
                    ['Subscription / Plan', `${selectedRegistration.subscription_tier}${selectedRegistration.is_premium ? ' · Premium' : ''}`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-slate-50 p-3">
                      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                      <dd className="mt-1 break-words text-slate-900">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          )}
          <section className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100"><tr><th className="p-3">Member</th><th className="p-3">Mobile / Account</th><th className="p-3">Plan</th><th className="p-3">Start</th><th className="p-3">Expiry</th><th className="p-3">Status</th><th className="p-3">Registered</th></tr></thead>
              <tbody>{members.members.map((member) => <tr key={member.id} className="border-t">
                <td className="p-3">{member.full_name || 'Member'}</td><td className="p-3">{member.mobile_number || member.id}</td>
                <td className="p-3">{member.plan_name || 'No plan'}</td><td className="p-3">{member.subscription_started_at ? new Date(member.subscription_started_at).toLocaleDateString() : '—'}</td>
                <td className="p-3">{member.subscription_expires_at ? new Date(member.subscription_expires_at).toLocaleDateString() : '—'}</td>
                <td className="p-3 capitalize">{member.subscription_status}</td><td className="p-3">{new Date(member.registered_at).toLocaleDateString()}</td>
              </tr>)}</tbody>
            </table>
          </section>
        </div>
      )}

      {section === 'support' && (
        <div className="space-y-4">
          {requests.map((request) => {
            const previousUserMessage = (request.support_messages ?? []).find((message) => !message.is_admin)?.message;
            const description = request.problem_description || previousUserMessage || request.subject;
            return (
            <article key={request.id} className="card space-y-3 p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-slate-900">{request.submitted_username || 'Support request'}</h2>
                  <p className="text-sm text-slate-600">{request.submitted_email || 'Email not provided'}</p>
                  <time className="text-xs text-slate-500">{new Date(request.created_at).toLocaleString()}</time>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{statusLabel(request.status)}</span>
                  <button type="button" onClick={() => {
                    if (selectedRequestId === request.id) {
                      setSelectedRequestId(null);
                      setSelectedRequestDetails(null);
                    } else {
                      void loadRequestDetails(request.id);
                    }
                  }} className="font-semibold text-teal-700 hover:underline">
                    {selectedRequestId === request.id ? 'Close' : 'View'}
                  </button>
                </div>
              </header>
              <p className="text-sm leading-relaxed text-slate-700">
                {description.slice(0, 180)}{description.length > 180 ? '…' : ''}
              </p>
              {selectedRequestId === request.id && selectedRequestDetails && (
                <div className="space-y-4 border-t border-slate-200 pt-4">
                  <section className="grid gap-3 text-sm sm:grid-cols-2">
                    <Detail label="User ID" value={selectedRequestDetails.user_id} />
                    <Detail label="Submitted Username" value={selectedRequestDetails.submitted_username} />
                    <Detail label="Submitted Email Address" value={selectedRequestDetails.submitted_email} />
                    <Detail label="Submission Date and Time" value={new Date(selectedRequestDetails.created_at).toLocaleString()} />
                    <Detail label="Current Status" value={statusLabel(selectedRequestDetails.status)} />
                    <Detail label="Complete Problem Description" value={selectedRequestDetails.problem_description} wide />
                    <Detail label="Registered Full Name" value={selectedRequestDetails.profile?.full_name} />
                    <Detail label="Registered Username" value={selectedRequestDetails.profile?.username} />
                    <Detail label="Registered Email Address" value={selectedRequestDetails.profile?.email_address} />
                    <Detail label="Registered Mobile Number" value={selectedRequestDetails.profile?.mobile_number} />
                    <Detail label="Gender" value={selectedRequestDetails.profile?.gender} />
                    <Detail label="District" value={selectedRequestDetails.profile?.district} />
                    <Detail label="State" value={selectedRequestDetails.profile?.state} />
                    <Detail label="Registration Date and Time" value={selectedRequestDetails.profile?.created_at ? new Date(selectedRequestDetails.profile.created_at).toLocaleString() : null} />
                    <Detail label="Subscription / Plan" value={selectedRequestDetails.profile ? `${selectedRequestDetails.profile.subscription_tier}${selectedRequestDetails.profile.is_premium ? ' · Premium' : ''}` : null} />
                  </section>
                  {(request.support_messages ?? []).length > 0 && (
                    <section className="space-y-2">
                      <h3 className="font-semibold text-slate-900">Previous support messages</h3>
                      {(request.support_messages ?? []).map((message) => (
                        <article key={message.id} className="rounded-lg bg-slate-50 p-3">
                          <p className="text-xs font-semibold text-slate-600">{message.is_admin ? 'Admin reply' : 'User message'} · {new Date(message.created_at).toLocaleString()}</p>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{message.message}</p>
                        </article>
                      ))}
                    </section>
                  )}
                  {requestUpdates.length > 0 && (
                    <section className="space-y-2">
                      <h3 className="font-semibold text-slate-900">Status and message history</h3>
                      {requestUpdates.map((update, index) => (
                        <article key={`${update.created_at}-${index}`} className="rounded-lg bg-emerald-50 p-3">
                          <p className="text-xs font-semibold text-slate-600">{statusLabel(update.status)} · {new Date(update.created_at).toLocaleString()}</p>
                          <p className="mt-1 text-sm text-slate-800">{update.status_message}</p>
                          {update.custom_message && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{update.custom_message}</p>}
                        </article>
                      ))}
                    </section>
                  )}
                  <form onSubmit={(event) => void updateStatus(event, request)} className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <h3 className="font-semibold text-slate-900">Update request</h3>
                    <label className="block text-sm font-medium text-slate-700">
                      Status
                      <select
                        required
                        aria-label="Support request status"
                        className="input-field mt-1"
                        value={statusDrafts[request.id] ?? ''}
                        disabled={busy}
                        onChange={(event) => setStatusDrafts((current) => ({ ...current, [request.id]: event.target.value as SupportStatus | '' }))}
                      >
                        <option value="" disabled>Select status</option>
                        <option value="under_review">Under Review</option>
                        <option value="unresolved">Unresolved</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      Optional message to this user
                      <textarea
                        maxLength={2000}
                        rows={3}
                        className="input-field mt-1"
                        value={customMessageDrafts[request.id] ?? ''}
                        disabled={busy}
                        onChange={(event) => setCustomMessageDrafts((current) => ({ ...current, [request.id]: event.target.value }))}
                      />
                    </label>
                    <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{busy ? 'Saving…' : 'Save Status and Notify User'}</button>
                  </form>
                </div>
              )}
            </article>
            );
          })}
          {!loading && requests.length === 0 && <p className="card p-5 text-sm text-slate-600">No support requests have been submitted.</p>}
        </div>
      )}

      {section === 'monitoring' && metrics && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">Updated {new Date(metrics.checked_at).toLocaleString()} · refreshes every 30 seconds</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              ['Active users · 5 min', metrics.active_users_5m], ['Registered members', metrics.registered_members],
              ['New registrations · 24 hr', metrics.new_registrations_24h], ['Active subscriptions', metrics.active_subscriptions],
              ['Learn sets · 24 hr', metrics.learn_sets_24h], ['Assignment submissions · 24 hr', metrics.assignment_submissions_24h],
              ['Mock attempts · 24 hr', metrics.mock_attempts_24h], ['New support requests', metrics.support_new],
              ['Application errors · 24 hr', metrics.application_errors_24h],
            ].map(([label, value]) => <div key={label} className="card p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value}</p></div>)}
          </div>
        </div>
      )}

      {section === 'update' && (
        <section className="card max-w-2xl p-5">
          <h2 className="font-heading font-bold text-lg text-slate-900">Full Platform Update</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">This starts a server-side release workflow only when a deployment integration is configured. The browser never receives deployment credentials. The workflow must run build checks and health verification before reporting completion.</p>
          <button type="button" className="btn-primary mt-4" disabled={busy} onClick={() => void startUpdate()}>{busy ? 'Starting…' : 'Start Update Workflow'}</button>
        </section>
      )}
    </section>
  );
}

function Detail({ label, value, wide = false }: { label: string; value: string | null | undefined; wide?: boolean }) {
  return (
    <div className={`rounded-lg bg-slate-50 p-3 ${wide ? 'sm:col-span-2' : ''}`}>
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-slate-900">{value || 'Not provided'}</p>
    </div>
  );
}
