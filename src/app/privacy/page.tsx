import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy | SuryaNexa Solar Street Management',
  description:
    'Privacy policy describing how SuryaNexa Solar Street Management handles account, location, and media evidence data.',
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-8 sm:p-10 shadow-xs space-y-6">
        <header className="space-y-2 border-b border-slate-100 pb-6">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
            SuryaNexa / Surya Sangam
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Privacy Policy
          </h1>
          <p className="text-sm text-slate-500">
            Effective Date: December 19, 2026
          </p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">1. Overview</h2>
          <p>
            SuryaNexa Solar Street Management (&ldquo;the Platform&rdquo;) is an
            internal operational platform used by authorized administrators,
            traders, vendors, drivers, field agents, and installers to manage
            solar street light survey, dispatch, tracking, delivery, and
            installation workflows.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            2. Information We Collect
          </h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong>Account Information:</strong> Name, email address, phone
              number, organization membership, and role assigned by an authorized
              administrator.
            </li>
            <li>
              <strong>Location Data (GPS):</strong> Site survey coordinates and
              foreground/background trip location points collected solely while
              an assigned driver or field agent actively operates a survey or
              delivery trip.
            </li>
            <li>
              <strong>Media &amp; Evidence:</strong> Photographs, loading and
              unloading videos, E-Way Bill documents, and remarks uploaded as
              proof of project execution.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            3. How We Use &amp; Store Data
          </h2>
          <p>
            Operational records are stored in Supabase (PostgreSQL with Row
            Level Security). Uploaded photos, videos, and documents are stored
            in the Platform&rsquo;s authorized Google Drive workspace using the{' '}
            <code>drive.file</code> scope. Data is used strictly for project
            execution, logistics tracking, quality checks, and auditability. We
            do not sell or share personal data for advertising.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">
            4. Data Retention &amp; Security
          </h2>
          <p>
            Access is restricted by role-based authentication and organization
            scoping. Trip location history is retained according to operational
            policy (30-day active window). Users may request account
            deactivation or data correction through their organization owner or
            Platform administrator.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">5. Contact</h2>
          <p>
            For privacy or data requests, contact your project administrator at{' '}
            <a
              href="mailto:admin@suryasangam.com"
              className="font-semibold text-sky-700 hover:underline"
            >
              admin@suryasangam.com
            </a>
            .
          </p>
        </section>

        <footer className="border-t border-slate-100 pt-5 text-xs text-slate-500">
          <Link href="/login" className="font-semibold text-sky-700 hover:underline">
            ← Back to Sign In
          </Link>
        </footer>
      </div>
    </main>
  );
}
