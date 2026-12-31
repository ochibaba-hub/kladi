import type { ProductRecord } from '../src/shared/types.ts';

export const CANONICAL_SITE_ORIGIN = 'https://kladi.co.ke';

export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority?: string;
}

/**
 * Generates a valid XML sitemap for KLADI using canonical HTTPS URLs on https://kladi.co.ke.
 * Includes only real, publicly accessible, indexable routes (excludes auth, account, cart,
 * checkout, orders, seller dashboard, admin console, API routes, and duplicate aliases).
 */
export function buildSitemapXml(products: ProductRecord[]): string {
  const seen = new Set<string>();
  const entries: SitemapEntry[] = [];

  const push = (entry: SitemapEntry) => {
    const cleanLoc = entry.loc.trim();
    if (!cleanLoc.startsWith(`${CANONICAL_SITE_ORIGIN}/`)) return;
    if (seen.has(cleanLoc)) return;
    seen.add(cleanLoc);
    entries.push({ ...entry, loc: cleanLoc });
  };

  // Core public pages matching actual routes in src/App.tsx
  // Note: /stylist shares the same landing view as / and declares canonical -> https://kladi.co.ke/
  push({
    loc: `${CANONICAL_SITE_ORIGIN}/`,
    changefreq: 'daily',
    priority: '1.0',
  });
  push({
    loc: `${CANONICAL_SITE_ORIGIN}/home`,
    changefreq: 'weekly',
    priority: '0.9',
  });
  push({
    loc: `${CANONICAL_SITE_ORIGIN}/marketplace`,
    changefreq: 'daily',
    priority: '0.9',
  });
  push({
    loc: `${CANONICAL_SITE_ORIGIN}/avatar`,
    changefreq: 'weekly',
    priority: '0.8',
  });
  push({
    loc: `${CANONICAL_SITE_ORIGIN}/discovery`,
    changefreq: 'daily',
    priority: '0.8',
  });

  // Published, approved public product detail pages only
  for (const product of products) {
    if (product.status !== 'approved') continue;
    if (!product.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(product.id)) continue;
    const updatedDate = product.updatedAt ? product.updatedAt.slice(0, 10) : undefined;
    push({
      loc: `${CANONICAL_SITE_ORIGIN}/product/${encodeURIComponent(product.id)}`,
      lastmod: updatedDate && /^\d{4}-\d{2}-\d{2}$/.test(updatedDate) ? updatedDate : undefined,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  const urlNodes = entries
    .map((entry) => {
      const parts = [`    <loc>${escapeXml(entry.loc)}</loc>`];
      if (entry.lastmod) parts.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      if (entry.changefreq) parts.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      if (entry.priority) parts.push(`    <priority>${entry.priority}</priority>`);
      return `  <url>\n${parts.join('\n')}\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes}\n</urlset>\n`;
}

/**
 * Generates robots.txt allowing Googlebot and standard crawlers on public pages
 * while disallowing private account, checkout, seller, admin, and API paths.
 */
export function buildRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /home',
    'Allow: /marketplace',
    'Allow: /product/',
    'Allow: /avatar',
    'Allow: /discovery',
    'Disallow: /admin',
    'Disallow: /seller',
    'Disallow: /account',
    'Disallow: /auth',
    'Disallow: /cart',
    'Disallow: /checkout',
    'Disallow: /orders',
    'Disallow: /api/',
    '',
    `Sitemap: ${CANONICAL_SITE_ORIGIN}/sitemap.xml`,
    '',
  ].join('\n');
}
