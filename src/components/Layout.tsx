import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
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
        <div className="min-h-screen bg-[#F7F5EF] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#DDD8CB] p-8 text-center rounded-xl">
            <h1 className="font-display text-3xl text-[#3A4B41] mb-2">Unexpected Error</h1>
            <p className="text-sm text-[#5C655F] mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm font-medium rounded-lg hover:bg-[#2B3830] transition-colors"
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
    window.addEventListener('kladi:recents-updated', handler);
    return () => window.removeEventListener('kladi:recents-updated', handler);
  }, [user]);

  const handleDeleteRecent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    await apiFetch(`/api/stylist/conversations/${id}`, { method: 'DELETE' }).catch(() => {});
    setRecents((prev) => prev.filter((c) => c.id !== id));
    window.dispatchEvent(new CustomEvent('kladi:conversation-deleted', { detail: { id } }));
  };

  // Auth screen uses exact full-bleed warm Wheat/ivory gradient matching screenshot (no sidebar)
  if (isAuthPage) {
    return (
      <div className="min-h-screen bg-[#F7F5EF] text-[#222B26]">
        {children}
        {activeToast && (
          <div
            role="status"
            className={`fixed bottom-6 right-6 z-50 px-5 py-3 text-sm shadow-lg rounded-lg flex items-center gap-3 border ${
              activeToast.tone === 'error'
                ? 'bg-[#6F2929] text-white border-[#8C3B3B]'
                : activeToast.tone === 'success'
                ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#E6CFA7]'
                : 'bg-white text-[#222B26] border-[#DDD8CB]'
            }`}
          >
            <span>{activeToast.message}</span>
            <button type="button" onClick={dismissToast} aria-label="Dismiss notification">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  }

  const navLinks = [
    { to: '/', label: 'New chat', icon: SquarePen, matchExact: true },
    { to: '/discovery', label: 'Library', icon: BookOpen, matchExact: false },
    { to: '/marketplace', label: 'Search for outfits', icon: Search, matchExact: false },
    { to: '/avatar', label: 'Customise your avatar', icon: UserRound, matchExact: false },
  ];

  const userInitial = (user?.displayName || 'K').trim().charAt(0).toUpperCase();

  const sidebarContent = (isMobile = false) => (
    <div className="h-full flex flex-col bg-[#3A4B41] text-[#F7F5EF] select-none">
      {/* Sidebar Header: Official Kladi Hanger Logo + Wordmark + Search + Collapse */}
      <div className="px-3.5 pt-3.5 pb-3 flex items-center justify-between gap-2">
        <Link
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2 min-w-0"
        >
          <img
            src={KLADI_LOGO_URL}
            alt="Kladi logo"
            className="w-7 h-7 object-cover rounded-[5px] bg-[#F7F5EF] shrink-0"
          />
          {(!collapsed || isMobile) && (
            <span className="font-display text-[21px] font-medium tracking-[0.04em] text-[#F7F5EF] truncate">
              Kladi
            </span>
          )}
        </Link>
        {(!collapsed || isMobile) && (
          <div className="flex items-center gap-1 text-[#F7F5EF]/70">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                navigate('/marketplace');
              }}
              className="p-1.5 rounded hover:bg-[#2F3E35] hover:text-[#E6CFA7] transition-colors"
              title="Search for outfits"
              aria-label="Search for outfits"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => (isMobile ? setMobileOpen(false) : setCollapsed(true))}
              className="p-1.5 rounded hover:bg-[#2F3E35] hover:text-[#E6CFA7] transition-colors"
              title="Toggle sidebar"
              aria-label="Toggle sidebar"
            >
              {isMobile ? <X className="w-4 h-4" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* Primary Navigation */}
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
              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] transition-colors ${
                isActive
                  ? 'bg-[#2E3C34] text-[#E6CFA7] font-medium'
                  : 'text-[#F7F5EF]/85 hover:bg-[#2E3C34]/70 hover:text-[#F7F5EF]'
              } ${collapsed && !isMobile ? 'justify-center' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Recents List */}
      {(!collapsed || isMobile) && (
        <div className="flex-1 overflow-y-auto px-3 pt-5 pb-3 min-h-0">
          <p className="text-[11px] font-medium text-[#E6CFA7]/65 px-2 pb-2 tracking-[0.02em]">
            Recents
          </p>
          {recents.length === 0 ? (
            <p className="text-[11.5px] text-[#F7F5EF]/45 px-2 py-1 leading-relaxed">
              {user ? 'Start a chat to see your styling history here.' : 'Sign in to save your chat history.'}
            </p>
          ) : (
            <div className="space-y-0.5">
              {recents.slice(0, 14).map((conv) => (
                <div
                  key={conv.id}
                  className="group flex items-center justify-between gap-1 px-2 py-1.5 rounded text-[12px] text-[#F7F5EF]/75 hover:bg-[#2E3C34]/80 hover:text-[#F7F5EF] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      navigate(`/?chat=${encodeURIComponent(conv.id)}`);
                    }}
                    className="text-left truncate flex-1"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteRecent(conv.id, e)}
                    className="opacity-0 group-hover:opacity-100 text-[#F7F5EF]/50 hover:text-[#E6CFA7]"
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

      {/* Compact Utility Links (Bag, Orders, Seller, Admin) */}
      {(!collapsed || isMobile) && (
        <div className="px-3 pb-2 pt-2 border-t border-[#F7F5EF]/10 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#F7F5EF]/60">
          <Link to="/cart" onClick={() => setMobileOpen(false)} className="inline-flex items-center gap-1 hover:text-[#E6CFA7]">
            <ShoppingBag className="w-3 h-3" /> Bag ({count})
          </Link>
          <Link to="/orders" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7]">
            Orders
          </Link>
          <Link to="/seller" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7]">
            Seller
          </Link>
          {user?.role === 'admin' && (
            <Link to="/admin" onClick={() => setMobileOpen(false)} className="hover:text-[#E6CFA7]">
              Admin
            </Link>
          )}
        </div>
      )}

      {/* Bottom User Row (Exact match to screenshot) */}
      <div className="px-3 py-3 border-t border-[#F7F5EF]/15 flex items-center justify-between gap-2">
        <Link
          to={user ? '/account' : '/auth'}
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          <span className="w-7 h-7 rounded-full bg-[#E6CFA7] text-[#3A4B41] font-semibold text-xs flex items-center justify-center shrink-0">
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
            className="text-[10.5px] text-[#E6CFA7]/85 hover:text-[#E6CFA7] whitespace-nowrap shrink-0"
          >
            {user ? 'Switch user' : 'Sign in'}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#F7F5EF] text-[#222B26]">
      {/* Desktop Left Feldgrau Sidebar */}
      <aside
        className={`hidden md:block h-full shrink-0 transition-[width] duration-200 border-r border-[#2B3830] ${
          collapsed ? 'w-[62px]' : 'w-[244px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Expand Sidebar Floating Button (when collapsed on desktop) */}
      {collapsed && (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="hidden md:flex fixed top-3 left-[70px] z-30 p-1.5 rounded-md bg-[#3A4B41] text-[#E6CFA7] shadow hover:bg-[#2B3830]"
          aria-label="Expand sidebar"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      )}

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-[260px] h-full shadow-2xl">{sidebarContent(true)}</div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Compact Mobile Top Bar */}
        <header className="md:hidden h-12 bg-[#3A4B41] text-[#F7F5EF] px-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 hover:bg-[#2E3C34] rounded"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <img src={KLADI_LOGO_URL} alt="Kladi" className="w-6 h-6 object-cover rounded bg-[#F7F5EF]" />
            <span className="font-display text-lg tracking-[0.06em]">Kladi</span>
          </div>
          <Link to="/cart" className="inline-flex items-center gap-1.5 text-xs text-[#E6CFA7]">
            <ShoppingBag className="w-4 h-4" />
            <span className="tabular-nums">{count}</span>
          </Link>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto">{children}</main>
      </div>

      {/* Toast Notification */}
      {activeToast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 px-5 py-3 text-sm shadow-lg rounded-lg flex items-center gap-3 border ${
            activeToast.tone === 'error'
              ? 'bg-[#6F2929] text-white border-[#8C3B3B]'
              : activeToast.tone === 'success'
              ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#E6CFA7]'
              : 'bg-white text-[#222B26] border-[#DDD8CB]'
          }`}
        >
          <span>{activeToast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
