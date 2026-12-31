import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  ShoppingBag,
  SquarePen,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { StylistConversation } from '../shared/types';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { KLADI_EASE, KLADI_SPRINGS } from '../lib/motion';
import { CookieConsentBanner } from './CookieConsentBanner';
import { BagDrawer } from './LiquidGlass';

export const KLADI_LOGO_URL = '/assets/aistudio/Gemini_Generated_Image_a00a08df2a75dbc1_44dcd689.jpeg';

export function ProductImage({
  src,
  alt,
  className = '',
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#EFECE3] text-[#3A4B41]/60 ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="text-center px-4">
          <img src={KLADI_LOGO_URL} alt="" className="w-10 h-10 object-contain mx-auto mb-1 opacity-70" />
          <span className="text-[10px] uppercase tracking-[0.14em] text-[#5C655F]">No image</span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen kladi-ambient-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full kladi-glass-deep p-8 text-center rounded-2xl">
            <h1 className="font-display text-3xl text-[#3A4B41] mb-2">Unexpected Error</h1>
            <p className="text-sm text-[#5C655F] mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm font-medium rounded-xl hover:bg-[#2B3830] transition-colors cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { count, activeToast, dismissToast } = useCart();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [recents, setRecents] = useState<StylistConversation[]>([]);

  const isAuthPage = location.pathname === '/auth';

  useEffect(() => {
    const loadRecents = () => {
      if (!user) {
        setRecents([]);
        return;
      }
      apiFetch<{ conversations: StylistConversation[] }>('/api/stylist/conversations')
        .then((d) => setRecents(d.conversations))
        .catch(() => setRecents([]));
    };
    loadRecents();
    const handler = () => loadRecents();
    const openBagHandler = () => setBagOpen(true);
    window.addEventListener('kladi:recents-updated', handler);
    window.addEventListener('kladi:open-bag', openBagHandler);
    return () => {
      window.removeEventListener('kladi:recents-updated', handler);
      window.removeEventListener('kladi:open-bag', openBagHandler);
    };
  }, [user]);

  const handleDeleteRecent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    await apiFetch(`/api/stylist/conversations/${id}`, { method: 'DELETE' }).catch(() => {});
    setRecents((prev) => prev.filter((c) => c.id !== id));
    window.dispatchEvent(new CustomEvent('kladi:conversation-deleted', { detail: { id } }));
  };

  const toastNode = (
    <AnimatePresence>
      {activeToast && (
        <motion.div
          key={activeToast.message}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 18, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.96 }}
          transition={KLADI_SPRINGS.snappy}
          className={`fixed bottom-6 right-6 z-[60] px-4 py-3 text-[13px] rounded-2xl flex items-center gap-3 max-w-[340px] ${
            activeToast.tone === 'error'
              ? 'bg-[#6F2929]/95 text-white border border-[#A45454]/60 shadow-[0_14px_34px_rgba(70,20,20,0.28)] backdrop-blur-xl'
              : activeToast.tone === 'success'
              ? 'kladi-glass-dark-deep text-[#F7F5EF]'
              : 'kladi-glass-deep text-[#222B26]'
          }`}
        >
          <span className="leading-snug">{activeToast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // Auth screen preserves full-bleed warm Wheat/ivory gradient (no sidebar)
  if (isAuthPage) {
    return (
      <div className="min-h-screen kladi-ambient-canvas text-[#222B26]">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25, ease: KLADI_EASE }}
        >
          {children}
        </motion.div>
        {toastNode}
      </div>
    );
  }

  const isFullScreenStudio =
    location.pathname === '/' || location.pathname === '/stylist' || location.pathname === '/avatar';

  const navLinks = [
    { to: '/', label: 'New chat', icon: SquarePen, matchExact: true },
    { to: '/discovery', label: 'Library', icon: BookOpen, matchExact: false },
    { to: '/marketplace', label: 'Search for outfits', icon: Search, matchExact: false },
    { to: '/avatar', label: 'Customise your avatar', icon: UserRound, matchExact: false },
  ];

  const userInitial = (user?.displayName || 'K').trim().charAt(0).toUpperCase();

  const sidebarContent = (isMobile = false) => (
    <div className="h-full flex flex-col text-[#F7F5EF] select-none">
      {/* Sidebar Header: Official Kladi Logo + Wordmark + Quick Search + Collapse */}
      <div className="px-3.5 pt-4 pb-3 flex items-center justify-between gap-2">
        <Link
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5 min-w-0 group"
        >
          <img
            src={KLADI_LOGO_URL}
            alt="Kladi logo"
            className="w-7 h-7 object-cover rounded-lg bg-[#F7F5EF] shrink-0 shadow-sm transition-transform duration-200 group-hover:scale-105"
          />
          {(!collapsed || isMobile) && (
            <span className="font-display text-[22px] font-medium tracking-[0.04em] text-[#F7F5EF] truncate">
              Kladi
            </span>
          )}
        </Link>
        {(!collapsed || isMobile) && (
          <div className="flex items-center gap-0.5 text-[#F7F5EF]/75">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => {
                setMobileOpen(false);
                navigate('/marketplace');
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-[#E6CFA7] transition-colors cursor-pointer"
              title="Search for outfits"
              aria-label="Search for outfits"
            >
              <Search className="w-3.5 h-3.5" />
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => (isMobile ? setMobileOpen(false) : setCollapsed(true))}
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-[#E6CFA7] transition-colors cursor-pointer"
              title="Toggle sidebar"
              aria-label="Toggle sidebar"
            >
              {isMobile ? <X className="w-4 h-4" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
            </motion.button>
          </div>
        )}
      </div>

      {/* Primary Navigation with Shared-Element Spring Active Indicator */}
      <nav className="px-2.5 space-y-0.5 mt-1" aria-label="Primary sidebar navigation">
        {navLinks.map((item) => {
          const Icon = item.icon;
          const isActive = item.matchExact
            ? location.pathname === '/' || location.pathname === '/stylist'
            : location.pathname.startsWith(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => {
                setMobileOpen(false);
                if (item.to === '/') {
                  window.dispatchEvent(new CustomEvent('kladi:new-chat'));
                }
              }}
              title={item.label}
              className={`relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-colors ${
                isActive
                  ? 'text-[#E6CFA7] font-medium'
                  : 'text-[#F7F5EF]/82 hover:bg-white/8 hover:text-[#F7F5EF]'
              } ${collapsed && !isMobile ? 'justify-center' : ''}`}
            >
              {isActive && (
                <motion.span
                  layoutId={isMobile ? 'kladi-nav-active-mobile' : 'kladi-nav-active-desktop'}
                  transition={KLADI_SPRINGS.tab}
                  className="absolute inset-0 rounded-xl bg-white/12 border border-[#E6CFA7]/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                />
              )}
              <Icon className="relative z-10 w-4 h-4 shrink-0" />
              {(!collapsed || isMobile) && <span className="relative z-10 truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Recents List */}
      {(!collapsed || isMobile) && (
        <div className="flex-1 overflow-y-auto px-3 pt-5 pb-3 min-h-0 kladi-scroll">
          <p className="text-[11px] font-medium text-[#E6CFA7]/95 px-2 pb-2 tracking-[0.02em]">
            Recents
          </p>
          {recents.length === 0 ? (
            <p className="text-[11.5px] text-[#F7F5EF]/75 px-2 py-1 leading-relaxed">
              {user ? 'Start a chat to see your styling history here.' : 'Sign in to save your chat history.'}
            </p>
          ) : (
            <div className="space-y-0.5">
              {recents.slice(0, 14).map((conv) => (
                <div
                  key={conv.id}
                  className="group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg text-[12px] text-[#F7F5EF]/78 hover:bg-white/10 hover:text-[#F7F5EF] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      navigate(`/?chat=${encodeURIComponent(conv.id)}`);
                    }}
                    className="text-left truncate flex-1 cursor-pointer"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteRecent(conv.id, e)}
                    className="opacity-0 group-hover:opacity-100 text-[#F7F5EF]/50 hover:text-[#E6CFA7] transition-opacity cursor-pointer"
                    aria-label="Delete chat"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Utility Links (Slide-over Bag Drawer + Orders + Seller + Admin) */}
      {(!collapsed || isMobile) && (
        <div className="px-3 pb-2.5 pt-2.5 border-t border-white/12 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#F7F5EF]/85">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setBagOpen(true);
            }}
            className="inline-flex items-center gap-1 hover:text-[#E6CFA7] transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-3 h-3" aria-hidden="true" />
            <span>Bag</span>
            <motion.span
              key={count}
              initial={{ scale: 1.3 }}
              animate={{ scale: 1 }}
              transition={KLADI_SPRINGS.snappy}
              className="tabular-nums"
            >
              ({count})
            </motion.span>
          </button>
          <Link to="/orders" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7] transition-colors">
            Orders
          </Link>
          <Link to="/seller" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7] transition-colors">
            Seller
          </Link>
          {user?.role === 'admin' && (
            <Link to="/admin" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7] transition-colors">
              Admin
            </Link>
          )}
          <Link
            to="/privacy"
            onClick={() => setMobileOpen(false)}
            className="inline-flex items-center gap-1 text-[#F7F5EF]/65 hover:text-[#E6CFA7] transition-colors"
            title="Privacy, Terms, Security & Legal Policies"
          >
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            <span>Trust &amp; Legal</span>
          </Link>
        </div>
      )}

      {/* Compact Bag & Trust icons when collapsed */}
      {collapsed && !isMobile && (
        <div className="mt-auto px-2 pb-2 flex flex-col items-center gap-1.5">
          <Link
            to="/privacy"
            title="Trust & Legal Policies"
            aria-label="Trust & Legal Policies"
            className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center text-[#F7F5EF]/70 hover:text-[#E6CFA7] transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
          </Link>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => setBagOpen(true)}
            title={`Bag (${count})`}
            aria-label={`Open bag (${count} items)`}
            className="relative w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center text-[#F7F5EF]/85 hover:text-[#E6CFA7] transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            {count > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E6CFA7] text-[#222B26] text-[9.5px] font-semibold tabular-nums flex items-center justify-center">
                {count}
              </span>
            )}
          </motion.button>
        </div>
      )}

      {/* Bottom User Row */}
      <div className="px-3 py-3 border-t border-white/12 flex items-center justify-between gap-2">
        <Link
          to={user ? '/account' : '/auth'}
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2 min-w-0 flex-1 group"
        >
          <span className="w-7 h-7 rounded-full bg-[#E6CFA7] text-[#3A4B41] font-semibold text-xs flex items-center justify-center shrink-0 shadow-sm transition-transform duration-200 group-hover:scale-105">
            {userInitial}
          </span>
          {(!collapsed || isMobile) && (
            <span className="text-[12px] text-[#F7F5EF] truncate font-medium">
              {user ? user.displayName : 'Guest'}
            </span>
          )}
        </Link>
        {(!collapsed || isMobile) && (
          <Link
            to={user ? '/account' : '/auth'}
            onClick={() => setMobileOpen(false)}
            className="text-[10.5px] text-[#E6CFA7]/90 hover:text-[#E6CFA7] whitespace-nowrap shrink-0 transition-colors"
          >
            {user ? 'Account' : 'Sign in'}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="h-screen w-screen flex overflow-hidden kladi-ambient-canvas text-[#222B26]"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && mobileOpen) setMobileOpen(false);
      }}
    >
      <a
        href="#kladi-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:bg-[#3A4B41] focus:text-[#F7F5EF] focus:rounded-xl focus:shadow-lg text-xs font-medium"
      >
        Skip to main content
      </a>

      {/* Desktop Floating Frosted Feldgrau Glass Rail */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 64 : 244 }}
        transition={KLADI_SPRINGS.gentle}
        className="hidden md:block shrink-0 my-2.5 ml-2.5 rounded-2xl kladi-glass-rail overflow-hidden relative z-20"
      >
        {sidebarContent(false)}
      </motion.aside>

      {/* Expand Sidebar Floating Glass Button (when collapsed on desktop) */}
      <AnimatePresence>
        {collapsed && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={KLADI_SPRINGS.snappy}
            whileTap={{ scale: 0.92 }}
            onClick={() => setCollapsed(false)}
            className="hidden md:flex fixed top-[22px] left-[96px] z-30 p-2 rounded-xl kladi-glass-light text-[#3A4B41] hover:bg-white cursor-pointer"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Animated Mobile Sidebar Glass Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 bg-[#1B241F]/40 backdrop-blur-[4px]"
              onClick={() => setMobileOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={KLADI_SPRINGS.sheet}
              className="relative z-10 w-[268px] h-full p-2.5 pr-0"
            >
              <div className="h-full kladi-glass-rail rounded-2xl overflow-hidden">
                {sidebarContent(true)}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Rounded Glass Main Workspace Area */}
      <motion.div
        layout
        transition={KLADI_SPRINGS.gentle}
        className="flex-1 flex flex-col min-w-0 min-h-0 h-full p-2 md:py-2.5 md:pr-2.5 md:pl-2.5 gap-2 overflow-hidden"
      >
        {/* Compact Frosted Mobile Top Bar */}
        <header className="md:hidden h-12 kladi-glass-rail text-[#F7F5EF] px-3 rounded-xl flex items-center justify-between shrink-0 z-20">
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => setMobileOpen(true)}
              className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </motion.button>
            <img src={KLADI_LOGO_URL} alt="Kladi" className="w-6 h-6 object-cover rounded-md bg-[#F7F5EF]" />
            <span className="font-display text-lg tracking-[0.06em]">Kladi</span>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => setBagOpen(true)}
            aria-label={`Open bag (${count} items)`}
            className="inline-flex items-center gap-1.5 text-xs text-[#E6CFA7] px-2 py-1 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span className="tabular-nums">{count}</span>
          </motion.button>
        </header>

        <div className="flex-1 min-h-0 flex flex-col rounded-2xl overflow-hidden kladi-glass-workspace relative">
          {isFullScreenStudio ? (
            <main
              id="kladi-main-content"
              tabIndex={-1}
              className="flex-1 min-h-0 overflow-hidden flex flex-col"
            >
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: KLADI_EASE }}
                className="flex-1 min-h-0 h-full"
              >
                {children}
              </motion.div>
            </main>
          ) : (
            <main
              id="kladi-main-content"
              tabIndex={-1}
              className="flex-1 min-h-0 overflow-y-auto flex flex-col kladi-scroll"
            >
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: KLADI_EASE }}
                className="flex-[1_0_auto] flex flex-col"
              >
                {children}
              </motion.div>
              <footer
                aria-label="Legal and trust links"
                className="border-t border-[#DDD8CB]/75 bg-[#F7F5EF]/90 backdrop-blur-sm px-5 py-3.5 text-[11px] text-[#4A534E] flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 shrink-0"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link to="/privacy" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Privacy</Link>
                  <Link to="/terms" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Terms</Link>
                  <Link to="/refunds" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Refunds</Link>
                  <Link to="/cookies" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Cookies</Link>
                  <Link to="/accessibility" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Accessibility</Link>
                  <Link to="/dmca" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Copyright / DMCA</Link>
                  <Link to="/business" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Business &amp; Security</Link>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('kladi:open-cookie-settings'))}
                    className="hover:text-[#2B3830] underline-offset-2 hover:underline cursor-pointer"
                  >
                    Cookie Settings
                  </button>
                  <Link to="/unsubscribe" className="hover:text-[#2B3830] underline-offset-2 hover:underline">Unsubscribe</Link>
                </div>
                <span className="text-[#4A534E]">© {new Date().getFullYear()} KLADI · Nairobi, Kenya</span>
              </footer>
            </main>
          )}
        </div>
      </motion.div>

      {/* Deep-Glass Slide-Over Shopping Bag Drawer */}
      <BagDrawer open={bagOpen} onClose={() => setBagOpen(false)} />

      {/* Cookie Consent Banner */}
      <CookieConsentBanner />

      {/* Floating Glass Toast Notification */}
      {toastNode}
    </div>
  );
}
