import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Cookie, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { KLADI_SPRINGS } from '../lib/motion';

const STORAGE_KEY = 'kladi_cookie_consent_v1';
const POLICY_VERSION = '2026-01';

export interface SavedCookieConsent {
  essential: true;
  preferences: boolean;
  analytics: boolean;
  policyVersion: string;
  updatedAt: string;
}

function readConsent(): SavedCookieConsent | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedCookieConsent;
    if (typeof parsed?.preferences === 'boolean' && typeof parsed?.analytics === 'boolean') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function CookieConsentBanner() {
  const [open, setOpen] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [preferences, setPreferences] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const existing = readConsent();
    if (!existing) {
      setOpen(true);
    } else {
      setPreferences(existing.preferences);
      setAnalytics(existing.analytics);
    }
    const reopen = () => {
      const current = readConsent();
      setPreferences(current?.preferences ?? false);
      setAnalytics(current?.analytics ?? false);
      setCustomizing(true);
      setOpen(true);
    };
    window.addEventListener('kladi:open-cookie-settings', reopen);
    return () => window.removeEventListener('kladi:open-cookie-settings', reopen);
  }, []);

  async function saveChoice(nextPrefs: boolean, nextAnalytics: boolean) {
    setSaving(true);
    const payload: SavedCookieConsent = {
      essential: true,
      preferences: nextPrefs,
      analytics: nextAnalytics,
      policyVersion: POLICY_VERSION,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
    try {
      await apiFetch('/api/consent', {
        method: 'POST',
        json: {
          preferences: nextPrefs,
          analytics: nextAnalytics,
          policyVersion: POLICY_VERSION,
        },
      });
    } catch {
      // Consent still respected locally if offline
    } finally {
      setSaving(false);
      setOpen(false);
      setCustomizing(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-label="Cookie and privacy preferences"
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          transition={KLADI_SPRINGS.gentle}
          className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-xl z-50 kladi-glass-deep rounded-2xl p-5 text-[#222B26]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cookie className="w-5 h-5 text-[#3A4B41] shrink-0" aria-hidden="true" />
              <h2 className="font-display text-xl text-[#2B3830] leading-tight">Your Cookie Choices</h2>
            </div>
            {readConsent() && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 text-[#4A534E] hover:text-[#222B26] rounded-full hover:bg-black/5 cursor-pointer"
                aria-label="Close cookie preferences"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#3D4641]">
            KLADI uses one strictly necessary session cookie to keep you signed in and protect your checkout. Optional preference and analytics storage stays off unless you choose to enable it.{' '}
            <Link to="/cookies" className="underline text-[#3A4B41] font-medium hover:text-[#2B3830]">
              Cookie Policy
            </Link>{' '}
            ·{' '}
            <Link to="/privacy" className="underline text-[#3A4B41] font-medium hover:text-[#2B3830]">
              Privacy Policy
            </Link>
            .
          </p>

          <AnimatePresence>
            {customizing && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="mt-3 space-y-2.5 border-t border-[#DDD8CB]/80 pt-3 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-[#222B26] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#3A4B41]" aria-hidden="true" /> Essential cookies
                      </p>
                      <p className="text-[#4A534E]">Required for login sessions, bag state, and security.</p>
                    </div>
                    <span className="text-[11px] font-medium text-[#3A4B41] shrink-0">Always on</span>
                  </div>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <p className="font-medium text-[#222B26]">Preferences</p>
                      <p className="text-[#4A534E]">Remembers language, sidebar state, and styling view preferences.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={preferences}
                      onChange={(e) => setPreferences(e.target.checked)}
                      className="w-4 h-4 accent-[#3A4B41]"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <p className="font-medium text-[#222B26]">Privacy-safe analytics</p>
                      <p className="text-[#4A534E]">Helps us improve try-on performance without third-party ad tracking.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={analytics}
                      onChange={(e) => setAnalytics(e.target.checked)}
                      className="w-4 h-4 accent-[#3A4B41]"
                    />
                  </label>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Equal-prominence buttons — zero dark patterns */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={saving}
              onClick={() => saveChoice(false, false)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-[#3A4B41]/60 bg-[#F7F5EF]/90 text-[#3A4B41] hover:bg-[#EFECE3] transition-colors disabled:opacity-60 cursor-pointer"
            >
              Reject Non-Essential
            </motion.button>
            {customizing ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={saving}
                onClick={() => saveChoice(preferences, analytics)}
                className="px-3 py-2 text-xs font-medium rounded-xl border border-[#3A4B41]/60 bg-white/90 text-[#2B3830] hover:bg-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                Save Choices
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={saving}
                onClick={() => setCustomizing(true)}
                className="px-3 py-2 text-xs font-medium rounded-xl border border-[#3A4B41]/60 bg-white/90 text-[#2B3830] hover:bg-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                Customize
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={saving}
              onClick={() => saveChoice(true, true)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-[#3A4B41] bg-[#3A4B41] text-[#F7F5EF] hover:bg-[#2B3830] transition-colors disabled:opacity-60 cursor-pointer"
            >
              Accept All
            </motion.button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
