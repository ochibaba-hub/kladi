import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import type { ProductRecord } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { ProductImage } from '../components/Layout';

export default function HomePage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ products: ProductRecord[] }>('/api/products')
      .then((d) => setProducts(d.products.slice(0, 4)))
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="bg-[#F7F5EF]">
      {/* Section 1: Editorial Hero */}
      <section className="relative h-[78vh] min-h-[540px] max-h-[820px] w-full overflow-hidden bg-[#222B26]">
        <img
          src="/src/assets/images/kladi_hero_editorial_1797616626393.jpg"
          alt="KLADI editorial tailoring in Feldgrau and Wheat"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#222B26]/85 via-[#222B26]/30 to-[#222B26]/20" />
        <div className="relative z-10 h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col justify-end pb-14 sm:pb-20">
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#E6CFA7] mb-3">
            Nairobi · AI Style Studio &amp; Marketplace
          </p>
          <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-medium text-[#F7F5EF] leading-[1.03] max-w-2xl mb-6">
            Tailored intelligence for how you dress.
          </h1>
          <p className="text-sm sm:text-base text-[#F7F5EF]/85 max-w-xl mb-8 leading-relaxed">
            Pair a bilingual AI fashion stylist with an interactive 3D Avatar Studio and discover independent East African and global tailoring.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/stylist"
              className="inline-flex items-center gap-2 bg-[#E6CFA7] text-[#222B26] px-6 py-3 text-sm font-medium hover:bg-[#D5BA8A] transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              Open AI Stylist
            </Link>
            <Link
              to="/avatar"
              className="inline-flex items-center gap-2 border border-[#F7F5EF]/60 text-[#F7F5EF] px-6 py-3 text-sm font-medium hover:bg-[#3A4B41]/80 transition-colors"
            >
              Launch 3D Avatar Studio
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Section 2: Featured Marketplace Edit */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
        <div className="flex items-end justify-between border-b border-[#DDD8CB] pb-5 mb-10">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F] mb-1">Curated Edit</p>
            <h2 className="font-display text-3xl sm:text-4xl text-[#3A4B41]">Feldgrau &amp; Wheat Capsule</h2>
          </div>
          <Link
            to="/marketplace"
            className="text-sm text-[#3A4B41] hover:underline underline-offset-4 whitespace-nowrap inline-flex items-center gap-1"
          >
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-3 animate-pulse">
                <div className="aspect-[4/3] bg-[#EFECE3]" />
                <div className="h-4 bg-[#EFECE3] w-3/4" />
                <div className="h-3 bg-[#EFECE3] w-1/3" />
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <p className="text-sm text-[#5C655F] py-8">No published marketplace pieces yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-10">
            {products.map((product) => (
              <Link key={product.id} to={`/product/${product.id}`} className="group block">
                <div className="aspect-[4/3] overflow-hidden bg-[#EFECE3] mb-3">
                  <ProductImage
                    src={product.images[0]}
                    alt={product.title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                  />
                </div>
                <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F] mb-1">
                  {product.categorySlug} · {product.isSampleCatalogue ? 'Sample Atelier' : product.sellerShopName}
                </p>
                <h3 className="font-display text-xl text-[#222B26] group-hover:text-[#3A4B41] transition-colors">
                  {product.title}
                </h3>
                <p className="text-sm tabular-nums text-[#3A4B41] font-medium mt-1">
                  {formatKes(product.priceKes)}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: AI Stylist & Avatar Split */}
      <section className="bg-[#FFFFFF] border-y border-[#DDD8CB]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2">
          <div className="aspect-[4/5] lg:aspect-auto lg:min-h-[540px] bg-[#EFECE3] overflow-hidden">
            <img
              src="/src/assets/images/kladi_stylist_look_1797616626625.jpg"
              alt="Minimalist Feldgrau and Wheat styled look"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-8 sm:p-14 lg:p-20 flex flex-col justify-center">
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F] mb-2">
              Personal Direction · English &amp; Kiswahili
            </p>
            <h2 className="font-display text-4xl sm:text-5xl text-[#3A4B41] leading-[1.08] mb-5">
              One studio for styling, fit, and shopping.
            </h2>
            <p className="text-sm sm:text-base text-[#5C655F] leading-relaxed mb-8">
              Configure your stylist’s personality, upload outfit photographs for grounded advice, adjust your parametric 3D avatar across face, hair, body, and garments, and save pieces directly to your library.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-[#DDD8CB] pt-7 mb-8">
              <div>
                <h3 className="font-display text-2xl text-[#222B26] mb-1">AI Stylist</h3>
                <p className="text-xs text-[#5C655F] leading-relaxed">
                  Climate-aware recommendations anchored strictly to verified marketplace items.
                </p>
              </div>
              <div>
                <h3 className="font-display text-2xl text-[#222B26] mb-1">3D Avatar Studio</h3>
                <p className="text-xs text-[#5C655F] leading-relaxed">
                  Interactive parametric mannequin with facial, hair, body, and 24-piece outfit controls.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-4">
              <Link
                to="/discovery"
                className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm font-medium hover:bg-[#2B3830] transition-colors"
              >
                Explore Discovery
              </Link>
              <Link
                to="/seller"
                className="border border-[#3A4B41] text-[#3A4B41] px-6 py-3 text-sm font-medium hover:bg-[#EFECE3] transition-colors"
              >
                Become a Seller
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
