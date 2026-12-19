import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  AuditLogRecord,
  ProductRecord,
  ProviderStatus,
  RefundRecord,
  SellerAccountRecord,
  SellerPayoutRecord,
  SellerVerificationRecord,
} from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

interface AdminOverview {
  stats: {
    users: number;
    sellers: number;
    pendingSellers: number;
    products: number;
    pendingProducts: number;
    orders: number;
    pendingRefunds: number;
    pendingPayouts: number;
    gmvKes: number;
  };
  integrations: ProviderStatus[];
  persistence: { mode: string; note: string };
  sellers: SellerAccountRecord[];
  verifications: SellerVerificationRecord[];
  products: ProductRecord[];
  refunds: RefundRecord[];
  payouts: SellerPayoutRecord[];
  auditLogs: AuditLogRecord[];
}

export default function AdminConsolePage() {
  const { user, refreshAuth } = useAuth();
  const { toast } = useCart();
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [data, setData] = useState<AdminOverview | null>(null);

  const loadOverview = () => {
    apiFetch<{ hasAdmin: boolean }>('/api/auth/admin-bootstrap-status')
      .then((d) => setHasAdmin(d.hasAdmin))
      .catch(() => {});

    if (user?.role === 'admin') {
      apiFetch<AdminOverview>('/api/admin/overview')
        .then(setData)
        .catch(() => setData(null));
    }
  };

  useEffect(() => {
    loadOverview();
  }, [user]);

  const handleClaimAdmin = async () => {
    try {
      await apiFetch('/api/auth/admin-bootstrap', { method: 'POST' });
      await refreshAuth();
      toast('Administrator access initialized.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to initialize admin.', 'error');
    }
  };

  const reviewSeller = async (id: string, status: 'approved' | 'rejected' | 'suspended') => {
    await apiFetch(`/api/admin/sellers/${id}/review`, { method: 'PATCH', json: { status } });
    toast(`Seller ${status}.`, 'success');
    loadOverview();
  };

  const reviewKyc = async (id: string, status: 'verified' | 'rejected') => {
    await apiFetch(`/api/admin/verifications/${id}/review`, { method: 'PATCH', json: { status } });
    toast(`KYC marked ${status}.`, 'success');
    loadOverview();
  };

  const moderateProduct = async (id: string, status: 'approved' | 'rejected' | 'archived') => {
    await apiFetch(`/api/admin/products/${id}/moderate`, { method: 'PATCH', json: { status } });
    toast(`Product ${status}.`, 'success');
    loadOverview();
  };

  const resolveRefund = async (id: string, status: 'approved' | 'rejected') => {
    await apiFetch(`/api/admin/refunds/${id}/resolve`, { method: 'PATCH', json: { status } });
    toast(`Refund ${status}.`, 'success');
    loadOverview();
  };

  const resolvePayout = async (id: string, status: 'approved' | 'paid' | 'rejected') => {
    await apiFetch(`/api/admin/payouts/${id}/resolve`, { method: 'PATCH', json: { status } });
    toast(`Payout ${status}.`, 'success');
    loadOverview();
  };

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Admin Console</h1>
        <p className="text-sm text-[#5C655F] mb-6">Administrator sign-in is required.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center bg-white border border-[#DDD8CB] my-12 p-10">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Administrator Access Required</h1>
        {hasAdmin === false ? (
          <>
            <p className="text-sm text-[#5C655F] mb-6">
              No administrator account exists yet on this environment. You may claim the initial one-time administrator role for <strong>{user.email}</strong>.
            </p>
            <button onClick={handleClaimAdmin} className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm">
              Initialize First Administrator
            </button>
          </>
        ) : (
          <p className="text-sm text-[#5C655F]">
            Your account ({user.email}) does not have administrator privileges.
          </p>
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-16">
        <div className="h-48 bg-[#EFECE3] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="border-b border-[#DDD8CB] pb-5">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">RBAC Protected</p>
        <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41]">KLADI Admin Console</h1>
        <p className="text-xs text-[#5C655F] mt-2">{data.persistence.note}</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">GMV (Paid Orders)</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{formatKes(data.stats.gmvKes)}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Pending Sellers</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{data.stats.pendingSellers}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Pending Products</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{data.stats.pendingProducts}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Open Refunds / Payouts</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">
            {data.stats.pendingRefunds} / {data.stats.pendingPayouts}
          </p>
        </div>
      </div>

      {/* Integration Readiness Table */}
      <section className="bg-white border border-[#DDD8CB] p-6">
        <h2 className="font-display text-2xl text-[#3A4B41] mb-4">External Integration Readiness</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#DDD8CB] text-[#5C655F] uppercase tracking-[0.1em]">
                <th className="py-2 pr-4">Service</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2">Notes</th>
              </tr>
            </thead>
            <tbody>
              {data.integrations.map((int) => (
                <tr key={int.name} className="border-b border-[#DDD8CB]/50">
                  <td className="py-2.5 pr-4 font-medium text-[#222B26]">{int.name}</td>
                  <td className="py-2.5 pr-4 uppercase text-[#3A4B41]">{int.mode}</td>
                  <td className="py-2.5 text-[#5C655F]">{int.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Moderation Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="bg-white border border-[#DDD8CB] p-6 space-y-3">
          <h2 className="font-display text-2xl text-[#3A4B41]">Sellers ({data.sellers.length})</h2>
          {data.sellers.map((s) => (
            <div key={s.id} className="flex flex-wrap justify-between gap-2 border-b border-[#DDD8CB] pb-2 text-xs">
              <div>
                <p className="font-medium text-[#222B26]">{s.shopName}</p>
                <p className="text-[#5C655F]">{s.status} · KYC {s.verificationStatus}</p>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => reviewSeller(s.id, 'approved')} className="border border-[#3A4B41] px-2 py-1 text-[#3A4B41]">Approve</button>
                <button onClick={() => reviewSeller(s.id, 'rejected')} className="border border-[#6F2929] px-2 py-1 text-[#6F2929]">Reject</button>
                <button onClick={() => reviewSeller(s.id, 'suspended')} className="border border-[#DDD8CB] px-2 py-1">Suspend</button>
              </div>
            </div>
          ))}
        </section>

        <section className="bg-white border border-[#DDD8CB] p-6 space-y-3">
          <h2 className="font-display text-2xl text-[#3A4B41]">Product Moderation ({data.products.length})</h2>
          {data.products.map((p) => (
            <div key={p.id} className="flex flex-wrap justify-between gap-2 border-b border-[#DDD8CB] pb-2 text-xs">
              <div>
                <p className="font-medium text-[#222B26]">{p.title}</p>
                <p className="text-[#5C655F]">{p.status} · {formatKes(p.priceKes)}</p>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => moderateProduct(p.id, 'approved')} className="border border-[#3A4B41] px-2 py-1 text-[#3A4B41]">Approve</button>
                <button onClick={() => moderateProduct(p.id, 'rejected')} className="border border-[#6F2929] px-2 py-1 text-[#6F2929]">Reject</button>
                <button onClick={() => moderateProduct(p.id, 'archived')} className="border border-[#DDD8CB] px-2 py-1">Archive</button>
              </div>
            </div>
          ))}
        </section>

        <section className="bg-white border border-[#DDD8CB] p-6 space-y-3">
          <h2 className="font-display text-2xl text-[#3A4B41]">KYC Verifications ({data.verifications.length})</h2>
          {data.verifications.length === 0 ? (
            <p className="text-xs text-[#5C655F]">No pending KYC submissions.</p>
          ) : (
            data.verifications.map((v) => (
              <div key={v.id} className="flex flex-wrap justify-between gap-2 border-b border-[#DDD8CB] pb-2 text-xs">
                <span>{v.documentName} ({v.idType}) · {v.status}</span>
                <div className="flex gap-1.5">
                  <button onClick={() => reviewKyc(v.id, 'verified')} className="border border-[#3A4B41] px-2 py-1">Verify</button>
                  <button onClick={() => reviewKyc(v.id, 'rejected')} className="border border-[#6F2929] px-2 py-1">Reject</button>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="bg-white border border-[#DDD8CB] p-6 space-y-3">
          <h2 className="font-display text-2xl text-[#3A4B41]">Refunds &amp; Payouts</h2>
          {data.refunds.map((r) => (
            <div key={r.id} className="flex justify-between gap-2 border-b border-[#DDD8CB] pb-2 text-xs">
              <span>Refund {r.orderNumber} · {formatKes(r.amountKes)} ({r.status})</span>
              {r.status === 'requested' && (
                <div className="flex gap-1.5">
                  <button onClick={() => resolveRefund(r.id, 'approved')} className="border border-[#3A4B41] px-2 py-1">Approve</button>
                  <button onClick={() => resolveRefund(r.id, 'rejected')} className="border border-[#6F2929] px-2 py-1">Reject</button>
                </div>
              )}
            </div>
          ))}
          {data.payouts.map((p) => (
            <div key={p.id} className="flex justify-between gap-2 border-b border-[#DDD8CB] pb-2 text-xs">
              <span>Payout {p.sellerShopName} · {formatKes(p.amountKes)} ({p.status})</span>
              {p.status === 'requested' && (
                <div className="flex gap-1.5">
                  <button onClick={() => resolvePayout(p.id, 'paid')} className="border border-[#3A4B41] px-2 py-1">Mark Paid</button>
                  <button onClick={() => resolvePayout(p.id, 'rejected')} className="border border-[#6F2929] px-2 py-1">Reject</button>
                </div>
              )}
            </div>
          ))}
          {data.refunds.length === 0 && data.payouts.length === 0 && (
            <p className="text-xs text-[#5C655F]">No open refund or payout requests.</p>
          )}
        </section>
      </div>

      {/* Audit Logs */}
      <section className="bg-white border border-[#DDD8CB] p-6">
        <h2 className="font-display text-2xl text-[#3A4B41] mb-3">Security Audit Log (Recent)</h2>
        <div className="max-h-60 overflow-y-auto text-xs space-y-1.5">
          {data.auditLogs.length === 0 ? (
            <p className="text-[#5C655F]">No audit entries recorded yet.</p>
          ) : (
            data.auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap justify-between border-b border-[#DDD8CB]/40 pb-1">
                <span className="font-medium text-[#222B26]">{log.action}</span>
                <span className="text-[#5C655F] tabular-nums">
                  {log.entityType} · {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
