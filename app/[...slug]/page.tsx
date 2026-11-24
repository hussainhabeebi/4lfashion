import type {Metadata} from 'next';
import {headers} from 'next/headers';
import Storefront from '../storefront';
import {publicCatalog, isPhone, productSeo} from '../../lib/server-catalog';
export const dynamic = 'force-dynamic';
type Props = {params: Promise<{slug?: string[]}>};

const productIdOf = async (params: Props['params']) => {
  const slug = (await params).slug || [];
  return slug[0] === 'products' && slug[1] ? decodeURIComponent(slug[1]) : '';
};

// Product pages get their own title, Google snippet, keywords and share image
// (the SEO fields staff write by hand or with "Write with AI" in the admin).
export async function generateMetadata({params}: Props): Promise<Metadata> {
  const id = await productIdOf(params);
  if (!id) return {};
  const seo = productSeo(await publicCatalog(), id);
  if (!seo) return {};
  return {title: seo.title, description: seo.description, keywords: seo.keywords, alternates: {canonical: seo.path},
    openGraph: {title: seo.title, description: seo.description, type: 'website', url: seo.path, images: seo.image ? [{url: seo.image}] : undefined}};
}

export default async function Page({params}: Props) {
  const [h, initial, id] = await Promise.all([headers(), publicCatalog(), productIdOf(params)]);
  const seo = id ? productSeo(initial, id) : null;
  return <>
    {seo && <script type="application/ld+json" dangerouslySetInnerHTML={{__html: JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c')}}/>}
    <Storefront initial={initial} mobile={isPhone(h.get('user-agent') || '')}/>
  </>;
}
