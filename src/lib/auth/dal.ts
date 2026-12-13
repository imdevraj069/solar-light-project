import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { AppRole, Profile } from '@/types/database';

export interface SessionContext {
  userId: string;
  email: string;
  profile: Profile | null;
  roles: AppRole[];
  isSuperAdmin: boolean;
}

export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('status', 'active'),
  ]);

  const roles = (roleRows ?? []).map((r) => r.role as AppRole);
  const profileRole = (profile as (Profile & { role?: string }) | null)?.role;
  if (profileRole && !roles.includes(profileRole as AppRole)) {
    roles.push(profileRole as AppRole);
  }

  return {
    userId: user.id,
    email: user.email ?? '',
    profile: (profile as Profile | null) ?? null,
    roles,
    isSuperAdmin: roles.includes('super_admin'),
  };
});

export async function requireAdmin(): Promise<SessionContext> {
  const session = await getSessionContext();
  if (!session) {
    redirect('/login');
  }

  if (session.profile?.status === 'inactive') {
    redirect('/login?error=inactive');
  }

  const isAdmin =
    session.roles.includes('super_admin') || session.roles.includes('admin');

  if (!isAdmin) {
    redirect('/login?error=unauthorized');
  }

  return session;
}

export async function requireSuperAdmin(): Promise<SessionContext> {
  const session = await requireAdmin();
  if (!session.isSuperAdmin) {
    throw new Error('Forbidden: Super Admin access required');
  }
  return session;
}
