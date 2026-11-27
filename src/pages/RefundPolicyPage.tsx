import { ArrowLeft, LifeBuoy } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { navigate } from '@/App';

const refundTerms = [
  {
    title: 'Refund Requests',
    detail: 'Please submit your refund request within 24 hours of making a payment. Each request will be reviewed, and we will do our best to resolve your issue.',
  },
  {
    title: 'Technical Issues',
    detail: "If you experience technical problems with learning materials, assignments, mock tests or subscriptions, please submit a request through the app's Support section.",
  },
  {
    title: 'Resolution Time',
    detail: 'Please allow up to 24 hours for your request to be reviewed and for us to work towards resolving your issue. We appreciate your patience.',
  },
  {
    title: 'Failed or Duplicate Payments',
    detail: 'If money is deducted but your subscription is not activated, or if you are charged more than once, please contact us through the Support section.',
  },
  {
    title: 'Refund Approval',
    detail: 'All refund requests will be reviewed individually and handled in accordance with applicable policies and laws. Submitting a request does not guarantee automatic approval.',
  },
];

export function RefundPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </button>

        <header className="card border-teal-100 bg-gradient-to-br from-white to-teal-50 p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">KHBV.D Education Platform</p>
          <h1 className="mt-2 font-heading text-2xl font-bold text-slate-900 sm:text-3xl">Refund &amp; Cancellation Policy</h1>
        </header>

        <section className="card p-5 sm:p-7">
          <ol className="space-y-5">
            {refundTerms.map((term, index) => (
              <li key={term.title} className="flex gap-3 text-sm leading-relaxed text-slate-700 sm:text-base">
                <span className="font-semibold text-teal-700">{index + 1}.</span>
                <p><strong className="text-slate-900">{term.title}:</strong> {term.detail}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="card space-y-3 p-5 sm:p-7">
          <h2 className="font-heading text-lg font-bold text-slate-900">A Message to Our Students</h2>
          <p className="text-sm leading-relaxed text-slate-700 sm:text-base">
            We are continuously working to make your learning experience better. We encourage you to continue your education with KHBV.D Education Platform.
          </p>
          <p className="text-sm leading-relaxed text-slate-700 sm:text-base">
            If you notice any errors or face any difficulties, please contact us through the Support section. Kindly remain patient while we review your request and work towards a solution.
          </p>
          <p className="font-semibold text-slate-900">Be Good. Do Good. Keep Learning.</p>
          <p className="font-semibold text-slate-900">All the Best for Your Future!</p>
          <p className="text-sm font-medium text-slate-600">— KHBV.D Education Platform</p>
        </section>

        <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-teal-100 bg-teal-50 p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <LifeBuoy className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
            <div>
              <h2 className="font-semibold text-slate-900">Need help with a request?</h2>
              <p className="mt-1 text-sm text-slate-600">Visit Support to submit a separate request or follow up on an existing one.</p>
            </div>
          </div>
          <button type="button" onClick={() => navigate('/support')} className="btn-primary shrink-0">
            Contact Support
          </button>
        </section>
      </main>
    </div>
  );
}
