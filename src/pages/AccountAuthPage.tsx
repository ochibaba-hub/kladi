import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { NotificationRecord, UserPreferences, UserProfileData } from '../shared/types';
import { apiFetch } from '../lib/api';
import { signInWithGoogleFirebase } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

import { KLADI_LOGO_URL } from '../components/Layout';

export function AuthPage() {
  const { user, login, register, loginWithGoogle } = useAuth();
  const { toast } = useCart();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phoneKe, setPhoneKe] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devResetHint, setDevResetHint] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (user) navigate('/');
  }, [user, navigate]);

  const switchMode = (next: 'login' | 'register' | 'forgot' | 'reset') => {
    setAuthError(null);
    setMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      if (mode === 'login') {
        await login(email, password);
        toast('Welcome back to KLADI.', 'success');
        navigate('/');
      } else if (mode === 'register') {
        await register({ email, password, displayName, phoneKe: phoneKe || undefined });
        toast('Account created.', 'success');
        navigate('/');
      } else if (mode === 'forgot') {
        const res = await apiFetch<{ message: string; localResetToken?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          json: { email },
        });
        toast(res.message, 'info');
        if (res.localResetToken) {
          setDevResetHint(res.localResetToken);
          setResetToken(res.localResetToken);
          setMode('reset');
        }
      } else if (mode === 'reset') {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          json: { token: resetToken, newPassword },
        });
        toast(res.message, 'success');
        setMode('login');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setAuthError(msg);
      toast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const formatGoogleError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Google sign-in popup was closed before completing.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `This domain (${window.location.hostname}) is not allowlisted in Firebase Authentication > Settings > Authorized domains yet. Use email sign-in or create an account below, or add this domain in Firebase Console.`;
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Google Sign-In is not enabled for this Firebase project yet. Enable it in Firebase Console > Authentication > Sign-in method.';
    }
    return err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.';
  };

  const handleGoogleSync = async () => {
    setGoogleLoading(true);
    setAuthError(null);
    try {
      const { user: fbUser, idToken } = await signInWithGoogleFirebase();
      await loginWithGoogle(idToken);
      toast(`Signed in as ${fbUser.displayName || fbUser.email}.`, 'success');
      navigate('/');
    } catch (err) {
      const msg = formatGoogleError(err);
      setAuthError(msg);
      toast(msg, 'error');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-12"
      style={{
        background: 'linear-gradient(135deg, #F8F5EE 0%, #EFE5CF 100%)',
      }}
    >
      <div className="w-full max-w-[400px] bg-[#FAF8F2] border border-[#E3DAC5] rounded-2xl shadow-[0_18px_50px_rgba(58,75,65,0.08)] p-8">
        <div className="text-center mb-6">
          <Link to="/" className="inline-block mb-3">
            <img
              src={KLADI_LOGO_URL}
              alt="Kladi"
              className="w-11 h-11 object-contain mx-auto rounded-lg"
            />
          </Link>
          <h1 className="font-display text-[30px] font-medium text-[#222B26] leading-tight">
            {mode === 'login' && 'Welcome Back'}
            {mode === 'register' && 'Create Account'}
            {mode === 'forgot' && 'Reset Password'}
            {mode === 'reset' && 'Set New Password'}
          </h1>
          <p className="text-[12.5px] text-[#5C655F] mt-1">
            {mode === 'login' && 'Sign in to your account to continue'}
            {mode === 'register' && 'Join Kladi to save outfits and avatars'}
            {mode === 'forgot' && 'Enter your email to receive a reset token'}
            {mode === 'reset' && 'Choose a strong new password'}
          </p>
        </div>

        {authError && (
          <div className="mb-4 rounded-lg border border-[#8C3B3B]/40 bg-[#6F2929]/10 px-3.5 py-2.5 text-[12px] text-[#6F2929] leading-relaxed">
            {authError}
            {mode === 'login' && /invalid email or password/i.test(authError) && (
              <div className="mt-1.5">
                New to Kladi?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold underline hover:text-[#3A4B41]"
                >
                  Create an account
                </button>
                {' · '}
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-semibold underline hover:text-[#3A4B41]"
                >
                  Reset password
                </button>
              </div>
            )}
            {mode === 'register' && /already exists/i.test(authError) && (
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold underline hover:text-[#3A4B41]"
                >
                  Sign in instead
                </button>
                {' · '}
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-semibold underline hover:text-[#3A4B41]"
                >
                  Forgot password?
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">Full Name</label>
                <input
                  required
                  placeholder="Enter your name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">Phone (Optional)</label>
                <input
                  placeholder="0712345678"
                  value={phoneKe}
                  onChange={(e) => setPhoneKe(e.target.value)}
                  className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
                />
              </div>
            </>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">Email Address</label>
              <input
                required
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
              />
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div>
              <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">Password</label>
              <input
                required
                type="password"
                minLength={mode === 'register' ? 8 : 1}
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
              />
            </div>
          )}

          {mode === 'reset' && (
            <>
              {devResetHint && (
                <p className="text-[11px] bg-[#EFECE3] border border-[#DDD8CB] rounded-lg p-2.5 text-[#3A4B41]">
                  SMTP is not configured locally; a single-use reset token has been prefilled for testing.
                </p>
              )}
              <div>
                <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">Reset Token</label>
                <input
                  required
                  placeholder="Enter reset token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[#222B26] mb-1">New Password</label>
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="8+ characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-[#DED7C7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white focus:border-[#3A4B41] outline-none"
                />
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting || googleLoading}
            className="w-full bg-[#3A4B41] text-[#F7F5EF] rounded-lg py-2.5 text-[13.5px] font-medium hover:bg-[#2B3830] disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
              ? 'Create Account'
              : mode === 'forgot'
              ? 'Send Reset Token'
              : 'Update Password'}
          </button>
        </form>

        {/* OR CONTINUE WITH divider */}
        {(mode === 'login' || mode === 'register') && (
          <>
            <div className="flex items-center gap-3 my-5">
              <div className="flex-1 h-px bg-[#E3DAC5]" />
              <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#5C655F]">
                Or continue with
              </span>
              <div className="flex-1 h-px bg-[#E3DAC5]" />
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={googleLoading || submitting}
                onClick={handleGoogleSync}
                className="w-full flex items-center justify-center gap-2.5 bg-white border border-[#DED7C7] rounded-lg py-2.5 text-[12.5px] font-medium text-[#222B26] hover:bg-[#F3EFE4] disabled:opacity-60 transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.59H1.27a12 12 0 0 0 0 10.82l4.01-3.11z" />
                  <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.59l4.01 3.11c.95-2.84 3.6-4.95 6.72-4.95z" />
                </svg>
                {googleLoading ? 'Connecting to Google...' : 'Continue with Google'}
              </button>
            </div>
          </>
        )}

        <div className="mt-5 text-center space-y-2 text-[12px] text-[#5C655F]">
          {mode === 'login' ? (
            <>
              <div>
                <button
                  type="button"
                  onClick={() => setMode('forgot')}
                  className="hover:text-[#3A4B41] transition-colors"
                >
                  Forgot your password?
                </button>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="text-[#3A4B41] font-medium hover:underline"
                >
                  Create an account
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setMode('login')}
              className="text-[#3A4B41] font-medium hover:underline"
            >
              Back to Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AccountPage() {
  const { user, logout, refreshAuth } = useAuth();
  const { toast } = useCart();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    if (!user) return;
    apiFetch<{ profile: UserProfileData; preferences: UserPreferences }>('/api/profile')
      .then((d) => {
        setProfile(d.profile);
        setPrefs(d.preferences);
      })
      .catch(() => {});
    apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications')
      .then((d) => setNotifications(d.notifications))
      .catch(() => {});
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Account</h1>
        <p className="text-sm text-[#5C655F] mb-6">Sign in to manage your profile, preferences, and orders.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    await apiFetch('/api/profile', {
      method: 'PATCH',
      json: { displayName: profile.displayName, bio: profile.bio, city: profile.city },
    });
    await refreshAuth();
    toast('Profile updated.', 'success');
  };

  const handleSavePrefs = async (language: 'en' | 'sw') => {
    const res = await apiFetch<{ preferences: UserPreferences }>('/api/preferences', {
      method: 'PATCH',
      json: { preferredLanguage: language },
    });
    setPrefs(res.preferences);
    toast('Preferences saved.', 'success');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      toast('Password updated.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to change password.', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    await apiFetch('/api/auth/delete-account', { method: 'DELETE' });
    await logout();
    toast('Account deleted.', 'info');
    navigate('/');
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DDD8CB] pb-5">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">
            {user.role} · {user.email}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41]">{user.displayName}</h1>
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          <Link to="/orders" className="border border-[#DDD8CB] bg-white px-4 py-2 hover:border-[#3A4B41]">Orders</Link>
          <Link to="/seller" className="border border-[#DDD8CB] bg-white px-4 py-2 hover:border-[#3A4B41]">Seller Hub</Link>
          <Link to="/admin" className="border border-[#DDD8CB] bg-white px-4 py-2 hover:border-[#3A4B41]">Admin</Link>
          <button type="button" onClick={() => logout().then(() => navigate('/'))} className="bg-[#3A4B41] text-[#F7F5EF] px-4 py-2">
            Sign Out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {profile && (
          <form onSubmit={handleSaveProfile} className="bg-white border border-[#DDD8CB] p-6 space-y-4">
            <h2 className="font-display text-2xl text-[#3A4B41]">Profile</h2>
            <input value={profile.displayName} onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" placeholder="Display name" />
            <input value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" placeholder="City" />
            <textarea rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" placeholder="Style bio" />
            <button type="submit" className="bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 text-sm">Save Profile</button>
          </form>
        )}

        <div className="space-y-6">
          <div className="bg-white border border-[#DDD8CB] p-6 space-y-3">
            <h2 className="font-display text-2xl text-[#3A4B41]">Style Preferences</h2>
            <div className="flex gap-2">
              {(['en', 'sw'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleSavePrefs(lang)}
                  className={`px-4 py-2 text-xs border ${
                    prefs?.preferredLanguage === lang ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#3A4B41]' : 'border-[#DDD8CB]'
                  }`}
                >
                  {lang === 'en' ? 'English' : 'Kiswahili'}
                </button>
              ))}
            </div>
            {!user.emailVerified && (
              <button
                type="button"
                onClick={async () => {
                  const res = await apiFetch<{ note: string }>('/api/auth/verify-email', { method: 'POST' });
                  toast(res.note, 'info');
                  refreshAuth();
                }}
                className="text-xs text-[#3A4B41] underline"
              >
                Verify email (local environment)
              </button>
            )}
          </div>

          <form onSubmit={handlePasswordChange} className="bg-white border border-[#DDD8CB] p-6 space-y-3">
            <h2 className="font-display text-2xl text-[#3A4B41]">Change Password</h2>
            <input required type="password" placeholder="Current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
            <input required type="password" minLength={8} placeholder="New password (8+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
            <button type="submit" className="bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 text-xs">Update Password</button>
          </form>
        </div>
      </div>

      <section className="bg-white border border-[#DDD8CB] p-6 space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="font-display text-2xl text-[#3A4B41]">Notifications ({notifications.length})</h2>
          {notifications.length > 0 && (
            <button
              type="button"
              onClick={() => apiFetch('/api/notifications/read-all', { method: 'PATCH' }).then(() => toast('All marked read.', 'info'))}
              className="text-xs text-[#3A4B41] underline"
            >
              Mark all read
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#5C655F]">No notifications.</p>
        ) : (
          notifications.slice(0, 6).map((n) => (
            <div key={n.id} className="border-b border-[#DDD8CB]/50 pb-2 text-xs">
              <p className="font-medium text-[#222B26]">{n.title}</p>
              <p className="text-[#5C655F]">{n.body}</p>
            </div>
          ))
        )}
      </section>

      <div className="border-t border-[#DDD8CB] pt-6 flex justify-between items-center">
        <p className="text-xs text-[#5C655F]">Deleting your account permanently removes your profile, avatars, outfits, and conversations.</p>
        <button type="button" onClick={handleDeleteAccount} className="border border-[#6F2929] text-[#6F2929] px-4 py-2 text-xs hover:bg-[#6F2929] hover:text-white">
          Delete Account
        </button>
      </div>
    </div>
  );
}
