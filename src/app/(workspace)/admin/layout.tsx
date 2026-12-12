import { requireAdmin } from '@/lib/auth/dal';
import { AdminShell } from '@/components/workspace/admin-shell';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAdmin();

  return (
    <AdminShell
      userName={session.profile?.full_name ?? 'Admin'}
      userEmail={session.email}
    >
      {children}
    </AdminShell>
  );
}
