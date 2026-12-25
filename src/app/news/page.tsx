import { Metadata } from 'next';
import { getAllNews, getActivePlacements } from '@/app/actions';
import NewsPageClient from './NewsPageClient';
import Breadcrumbs from '@/components/Breadcrumbs';
import { ItemListJsonLd } from '@/components/JsonLd';

export const revalidate = 300; // ISR: serve cached HTML, hit Postgres at most once per 5 min

export const metadata: Metadata = {
  title: 'AI in Film',
  description: 'What changed for filmmakers worldwide as AI reaches film: studios, tools, festivals and audiences. Every story checked at its source.',
  openGraph: {
    title: 'AI in Film | Film Resource Africa',
    description: 'What changed for filmmakers worldwide as AI reaches film: studios, tools, festivals and audiences. Every story checked at its source.',
    siteName: 'Film Resource Africa',
  },
  twitter: {
    card: 'summary',
    title: 'AI in Film | Film Resource Africa',
    description: 'What changed for filmmakers worldwide as AI reaches film: studios, tools, festivals and audiences. Every story checked at its source.',
  },
  alternates: {
    canonical: 'https://film-resource-africa.com/news',
  },
};

export default async function NewsPage() {
  const [news, placements] = await Promise.all([
    getAllNews(),
    getActivePlacements(),
  ]);
  // Growth + Headline placements for the news feed
  const newsPlaycements = placements.filter(
    p => p.section === 'Latest News' && (p.partner_bundle === 'growth' || p.partner_bundle === 'headline')
  );

  const newsListItems = news
    .filter((n) => n.slug)
    .map((n) => ({ name: n.title, url: `/news/${n.slug}` }));

  return (
    <>
      <div className="container mx-auto px-4 pt-6">
        <Breadcrumbs items={[{ name: 'Home', href: '/' }, { name: 'AI in Film', href: '/news' }]} />
      </div>
      <ItemListJsonLd name="AI in Film" description="What changed for filmmakers worldwide as AI reaches film: studios, tools, festivals and audiences. Every story checked at its source." items={newsListItems} />
      <NewsPageClient news={news} placements={newsPlaycements} />
    </>
  );
}
