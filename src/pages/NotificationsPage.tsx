import { useEffect, useState } from 'react';
import { ArrowLeft, Bell, LifeBuoy } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { navigate } from '@/App';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

type SupportStatus = 'under_review' | 'unresolved' | 'resolved';

interface UserNotification {
  id: string;
  request_id: string;
  title: string;
  status: SupportStatus;
  status_message: string;
  custom_message: string | null;
  created_at: string;
  read_at: string | null;
}

const statusLabels: Record<SupportStatus, string> = {
  under_review: 'Under Review',
  unresolved: 'Unresolved',
  resolved: 'Resolved',
};

export function NotificationsPage() {
  const { session } = useAuth();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session) return;
    let active = true;
    const refresh = async () => {
      setLoading(true);
      const { data, error: loadError } = await supabase.from('user_notifications')
        .select('id, request_id, title, status, status_message, custom_message, created_at, read_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false });
      if (!active) return;
      if (loadError) {
        setError(`Notifications could not be loaded (${loadError.code ?? 'database error'}).`);
      } else {
        setError('');
        setNotifications((data ?? []) as UserNotification[]);
      }
      setLoading(false);
    };
    void refresh();
    const channel = supabase.channel(`notifications-page-${session.user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'user_notifications',
        filter: `user_id=eq.${session.user.id}`,
      }, () => void refresh())
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [session]);

  const markAsRead = async (notification: UserNotification) => {
    if (notification.read_at) return;
    setBusy(true);
    setError('');
    const readAt = new Date().toISOString();
    const { error: updateError } = await supabase.from('user_notifications')
      .update({ read_at: readAt })
      .eq('id', notification.id)
      .eq('user_id', session?.user.id)
      .is('read_at', null);
    if (updateError) {
      setError(`Notification could not be marked as read (${updateError.code ?? 'database error'}).`);
    } else {
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, read_at: readAt } : item));
    }
    setBusy(false);
  };

  const markAllAsRead = async () => {
    if (!session) return;
    const unreadIds = notifications.filter((notification) => !notification.read_at);
    if (unreadIds.length === 0) return;
    setBusy(true);
    setError('');
    const readAt = new Date().toISOString();
    const { error: updateError } = await supabase.from('user_notifications')
      .update({ read_at: readAt })
      .eq('user_id', session.user.id)
      .is('read_at', null);
    if (updateError) {
      setError(`Notifications could not be marked as read (${updateError.code ?? 'database error'}).`);
    } else {
      setNotifications((current) => current.map((item) => item.read_at ? item : { ...item, read_at: readAt }));
    }
    setBusy(false);
  };

  const unreadCount = notifications.filter((notification) => !notification.read_at).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <button type="button" onClick={() => navigate('/dashboard')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </button>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-100"><Bell className="h-5 w-5 text-teal-800" /></span>
            <div>
              <h1 className="font-heading text-2xl font-bold text-slate-900">Notifications</h1>
              <p className="text-sm text-slate-600">{unreadCount} unread notification{unreadCount === 1 ? '' : 's'}</p>
            </div>
          </div>
          <button type="button" onClick={() => void markAllAsRead()} disabled={busy || unreadCount === 0} className="btn-secondary text-sm disabled:opacity-50">
            Mark all as read
          </button>
        </header>

        {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {loading && <p role="status" className="card p-5 text-sm text-slate-600">Loading notifications…</p>}
        {!loading && notifications.length === 0 && <p className="card p-6 text-sm text-slate-600">You don’t have any notifications yet.</p>}

        <section className="space-y-3" aria-label="Notification history">
          {notifications.map((notification) => (
            <article key={notification.id} className={`card space-y-3 border-l-4 p-5 ${notification.read_at ? 'border-l-slate-200' : 'border-l-teal-600'}`}>
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading font-bold text-slate-900">{notification.title}</h2>
                  <p className="mt-1 text-sm font-semibold text-teal-800">{statusLabels[notification.status]}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${notification.read_at ? 'bg-slate-100 text-slate-600' : 'bg-teal-100 text-teal-800'}`}>
                  {notification.read_at ? 'Read' : 'Unread'}
                </span>
              </header>
              <p className="text-sm leading-relaxed text-slate-700">{notification.status_message}</p>
              {notification.custom_message && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">{notification.custom_message}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div>
                  <p className="text-xs text-slate-500">Related support request</p>
                  <p className="break-all text-xs text-slate-700">{notification.request_id}</p>
                  <time className="mt-1 block text-xs text-slate-500">{new Date(notification.created_at).toLocaleString()}</time>
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => navigate('/support')} className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:underline">
                    <LifeBuoy className="h-4 w-4" /> View Support
                  </button>
                  {!notification.read_at && (
                    <button type="button" onClick={() => void markAsRead(notification)} disabled={busy} className="text-sm font-semibold text-slate-600 hover:underline disabled:opacity-50">
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
