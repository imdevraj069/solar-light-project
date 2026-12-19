import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms & Conditions | SuryaNexa Solar Street Management',
  description:
    'Terms and conditions governing the use of the SuryaNexa Solar Street Management platform.',
};

export default function TermsAndConditionsPage() {
  return (
    <main className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-8 sm:p-10 shadow-xs space-y-6">
        <header className="space-y-2 border-b border-slate-100 pb-6">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
            SuryaNexa / Surya Sangam
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Terms &amp; Conditions
          </h1>
          <p className="text-sm text-slate-500">
            Effective Date: December 19, 2026
          </p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">1. Authorized Use</h2>
          <p>
            Access to SuryaNexa Solar Street Management (&ldquo;the Platform&rdquo;)
            is restricted to authorized administrators, traders, vendors, drivers,
            field agents, and installers assigned to active projects. You must
            keep your login credentials confidential and report unauthorized
            access immediately.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            2. Accuracy of Field &amp; Operational Records
          </h2>
          <p>
            Users are responsible for ensuring that submitted surveys, loading
            videos, E-Way Bill details, delivery receipt quantities, discrepancy
            notes, and installation evidence accurately reflect physical project
            status. Submitting fabricated or misleading evidence is strictly
            prohibited.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            3. Location Tracking &amp; Media Uploads
          </h2>
          <p>
            By using the field application during an assigned survey or delivery
            trip, you consent to operational GPS tracking and upload of required
            photographs, videos, and documents to the Platform&rsquo;s authorized
            cloud storage (Supabase and Google Drive).
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            4. Service Availability &amp; Liability
          </h2>
          <p>
            The Platform is provided on an &ldquo;as is&rdquo; basis for project
            management and field coordination. While reasonable efforts are made
            to maintain uptime and data integrity, administrators are not liable
            for indirect losses caused by network outages or third-party service
            interruptions.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">5. Contact</h2>
          <p>
            For questions regarding these terms, contact{' '}
            <a
              href="mailto:admin@suryasangam.com"
              className="font-semibold text-sky-700 hover:underline"
            >
              admin@suryasangam.com
            </a>
            .
          </p>
        </section>

        <footer className="flex items-center justify-between border-t border-slate-100 pt-5 text-xs text-slate-500">
          <Link href="/login" className="font-semibold text-sky-700 hover:underline">
            ← Back to Sign In
          </Link>
          <Link href="/privacy" className="font-semibold text-sky-700 hover:underline">
            Privacy Policy
          </Link>
        </footer>
      </div>
    </main>
  );
}
