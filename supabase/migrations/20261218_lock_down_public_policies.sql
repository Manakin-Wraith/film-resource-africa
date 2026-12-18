-- Close public access that nothing in the app uses. The site and jobs connect with the
-- service_role key, which bypasses RLS. The public (anon) key ships in the browser, and anyone
-- can become "authenticated" by requesting a magic link, so neither role can be trusted.
-- Apply by hand in the Supabase SQL editor. Undo: supabase/rollback/20261218_lock_down_public_policies.sql
begin;

-- news: anyone could insert, and read unpublished items and submitter emails
drop policy "Allow authenticated insert on news" on public.news;
drop policy "Allow public read on news" on public.news;

-- contacts: any signed-in user could read, change and delete every message
drop policy "Allow admin all" on public.contacts;
drop policy "Allow public insert" on public.contacts;
drop policy "Allow public inserts on contacts" on public.contacts;

-- subscribers: any signed-in user could read every email address
drop policy "Allow admin to view" on public.newsletter_subscriptions;
drop policy "Allow public signup" on public.newsletter_subscriptions;

-- anyone could insert an already-approved listing, skipping review
drop policy "Anyone can submit a listing" on public.call_sheet_listings;

-- named "service role" but open to everyone, including delete
drop policy "Service role full access on tweet_log" on public.tweet_log;

drop policy "Anyone can insert sponsored clicks" on public.sponsored_clicks;
drop policy "Service role can read sponsored clicks" on public.sponsored_clicks;
drop policy "Anyone can insert sponsored impressions" on public.sponsored_impressions;
drop policy "Service role can read sponsored impressions" on public.sponsored_impressions;

-- anyone could upload any file to the public bucket (public file URLs keep working)
drop policy "Anyone can upload directory logos" on storage.objects;

-- pending and rejected opportunities were readable
alter policy "Public can read opportunities" on public.opportunities using (status = 'approved');

revoke execute on function public.archive_closed_opportunities() from public, anon, authenticated;
grant execute on function public.archive_closed_opportunities() to service_role;
revoke execute on function public.redeem_afx_invite() from public, anon;
grant execute on function public.redeem_afx_invite() to authenticated, service_role;

commit;
