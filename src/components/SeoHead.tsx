import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const SITE_ORIGIN = 'https://kladi.co.ke';
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-kladi.jpg`;

interface RouteSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  noindex?: boolean;
}

const DEFAULT_META: RouteSeoMeta = {
  title: 'KLADI — Kenyan AI Fashion Stylist & Online Marketplace',
  description:
    'Discover KLADI, Kenya’s AI-powered fashion styling platform and online fashion marketplace with an interactive 3D Avatar Studio.',
  canonicalPath: '/',
};

const ROUTE_META: Record<string, RouteSeoMeta> = {
  '/': DEFAULT_META,
  '/stylist': {
    ...DEFAULT_META,
    canonicalPath: '/',
  },
  '/home': {
    title: 'KLADI Home — Kenyan Fashion Edit & AI Style Studio',
    description:
      'Explore curated Kenyan and East African fashion, chat with the KLADI AI Stylist, and preview pieces in the 3D Avatar Studio.',
    canonicalPath: '/home',
  },
  '/marketplace': {
    title: 'KLADI Marketplace — Shop Kenyan & East African Fashion',
    description:
      'Browse independent Kenyan fashion designers, boutiques, and curated apparel on the KLADI online fashion marketplace.',
    canonicalPath: '/marketplace',
  },
  '/avatar': {
    title: '3D Avatar Studio & Virtual Fitting Room — KLADI',
    description:
      'Import your rigged 3D avatar (.glb), explore hairstyles, switch poses, and preview KLADI fashion looks in 3D.',
    canonicalPath: '/avatar',
  },
  '/discovery': {
    title: 'Style Discovery & Saved Outfits — KLADI',
    description:
      'Search outfits, browse curated Kenyan fashion pieces, and organize your saved looks on KLADI.',
    canonicalPath: '/discovery',
  },
  '/auth': {
    title: 'Sign In — KLADI',
    description: 'Sign in to your private KLADI account.',
    canonicalPath: '/auth',
    noindex: true,
  },
  '/account': {
    title: 'Account Settings — KLADI',
    description: 'Manage your private KLADI profile and preferences.',
    canonicalPath: '/account',
    noindex: true,
  },
  '/cart': {
    title: 'Shopping Bag — KLADI',
    description: 'Review items in your KLADI shopping bag.',
    canonicalPath: '/cart',
    noindex: true,
  },
  '/checkout': {
    title: 'Checkout — KLADI',
    description: 'Complete your KLADI marketplace order securely.',
    canonicalPath: '/checkout',
    noindex: true,
  },
  '/orders': {
    title: 'Orders — KLADI',
    description: 'Track your KLADI orders, deliveries, and buyer protection.',
    canonicalPath: '/orders',
    noindex: true,
  },
  '/seller': {
    title: 'Seller Hub — KLADI',
    description: 'Manage your KLADI storefront, orders, deliveries, and payouts.',
    canonicalPath: '/seller',
    noindex: true,
  },
  '/admin': {
    title: 'Administration — KLADI',
    description: 'Private KLADI administration portal.',
    canonicalPath: '/admin',
    noindex: true,
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function setPageSeo(meta: {
  title: string;
  description: string;
  canonicalPath: string;
  image?: string;
  noindex?: boolean;
}) {
  const canonicalUrl = `${SITE_ORIGIN}${meta.canonicalPath.startsWith('/') ? meta.canonicalPath : `/${meta.canonicalPath}`}`;
  const ogImage =
    meta.image && meta.image.startsWith('https://')
      ? meta.image
      : meta.image && meta.image.startsWith('/')
      ? `${SITE_ORIGIN}${meta.image}`
      : DEFAULT_IMAGE;

  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.noindex ? 'noindex, nofollow' : 'index, follow');
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:site_name', 'KLADI');
  upsertMeta('property', 'og:locale', 'en_KE');
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:image', ogImage);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', ogImage);
}

export function SeoHead() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (pathname.startsWith('/product/')) {
      // ProductDetailPage updates title, description, canonical, and JSON-LD once product loads
      upsertCanonical(`${SITE_ORIGIN}${pathname}`);
      upsertMeta('name', 'robots', 'index, follow');
      return;
    }
    const meta = ROUTE_META[pathname] || DEFAULT_META;
    setPageSeo(meta);
  }, [pathname]);

  return null;
}
