import { redirect } from 'next/navigation';
import { getAdminUser } from '@/lib/admin';
import { isAdminEmail } from '@/lib/adminEmails';
import { createSupabaseServerClient, getSessionUser } from '@/lib/supabase/server';

export const metadata = {
  title: 'Admin',
  robots: 'noindex, nofollow',
};

// Fixed, never taken from request headers: a sign-in link must only point at our own site.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL
  || (process.env.NODE_ENV === 'production' ? 'https://film-resource-africa.com' : 'http://localhost:3000');

async function sendLink(formData: FormData) {
  'use server';
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  // Only allowlisted addresses get a link. The reply is the same either way.
  if (isAdminEmail(email)) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${SITE_URL}/auth/callback?next=/admin` },
    });
    if (error) {
      console.error('Admin sign-in link failed:', error.message);
      redirect('/admin/login?error=send_failed');
    }
  }
  redirect('/admin/login?sent=1');
}

async function signOut() {
  'use server';
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect('/admin/login');
}

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; error?: string }>;
}) {
  if (await getAdminUser()) redirect('/admin');
  const { sent, error } = await searchParams;
  const user = await getSessionUser();

  const message = sent
    ? 'If that address has admin access, a sign-in link is on its way. Open it in this browser.'
    : error
      ? 'Sign-in failed. Please request a new link.'
      : null;

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'var(--background)' }}>
      <div className="w-full max-w-sm rounded-2xl border border-line p-8 space-y-6"
        style={{ background: 'var(--surface)' }}>
        <h1 className="font-heading font-bold text-xl text-center">Admin access</h1>
        {message && <p className="text-sm text-center">{message}</p>}
        {user && (
          <form action={signOut} className="text-sm text-center space-y-2">
            <p>You are signed in, but this account does not have admin access.</p>
            <button type="submit" className="underline">Sign out</button>
          </form>
        )}
        <form action={sendLink} className="space-y-4">
          <input
            type="email"
            name="email"
            required
            autoFocus
            placeholder="Email address"
            className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            style={{
              background: 'rgba(31,24,19,0.04)',
              border: '1px solid var(--line-mid)',
              color: 'var(--foreground)',
            }}
          />
          <button
            type="submit"
            className="w-full h-11 rounded-xl font-bold text-sm bg-primary text-white"
          >
            Email me a sign-in link
          </button>
        </form>
      </div>
    </div>
  );
}
