import { getOpportunityBySlug } from '@/app/actions';
import { buildDeadlineEvent, buildIcs } from '@/lib/calendar';

// Cache like the listing page: at most one database read per listing every 5 minutes.
export const revalidate = 300;

/** GET /api/calendar/<slug>.ics — the listing's deadline as a downloadable calendar file. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params;
  const slug = raw.replace(/\.ics$/i, '');
  if (!slug || slug.length > 200) {
    return new Response('Not found', { status: 404 });
  }

  const opp = await getOpportunityBySlug(slug);
  if (!opp || opp.application_status === 'closed') {
    return new Response('Not found', { status: 404 });
  }

  const event = buildDeadlineEvent(opp);
  if (!event) {
    return new Response('This opportunity has no fixed deadline date.', { status: 404 });
  }

  return new Response(buildIcs(event), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slug.replace(/[^\w-]/g, '') || 'fra'}-deadline.ics"`,
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  });
}
