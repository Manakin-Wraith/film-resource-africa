import 'server-only';
import { getSessionUser } from '@/lib/supabase/server';
import { isAdminEmail } from '@/lib/adminEmails';

/** The signed-in admin, or null. Requires a Supabase session with a confirmed, allowlisted email. */
export async function getAdminUser() {
  const user = await getSessionUser();
  return user?.email_confirmed_at && isAdminEmail(user.email) ? user : null;
}

/** Call first in every admin server action: each one is a public HTTP endpoint. */
export async function requireAdmin() {
  if (!(await getAdminUser())) throw new Error('Not authorised');
}
