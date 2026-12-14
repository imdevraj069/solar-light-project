import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/dal';

export default async function VendorWorkspacePage() {
  const session = await getSessionContext();
  if (!session) redirect('/login');

  return (
    <div className="min-h-screen bg-slate-50 p-6 lg:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h1 className="text-2xl font-bold text-slate-900">Vendor Workspace</h1>
          <p className="text-sm text-slate-500 mt-1">
            Signed in as {session.email} · Manage field agents, unloading receipts, 13-stage installations, and QC evidence.
          </p>
        </div>
      </div>
    </div>
  );
}
