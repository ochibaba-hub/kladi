import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  AdminFinancialSummary,
  AuditLogRecord,
  DisputeRecord,
  FinancialLedgerEntry,
  PlatformCommerceSettings,
  ProductRecord,
  ProviderStatus,
  RefundRecord,
  SellerAccountRecord,
  SellerPayoutRecord,
  SellerVerificationRecord,
} from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch, getApiToken } from '../lib/api';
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
    openDisputes?: number;
    gmvKes: number;
  };
  financialSummary?: AdminFinancialSummary;
  platformSettings?: PlatformCommerceSettings;
  disputes?: DisputeRecord[];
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
  const { user } = useAuth();
  const { toast } = useCart();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [ledger, setLedger] = useState<FinancialLedgerEntry[]>([]);
  const [securityOverview, setSecurityOverview] = useState<{
    controls: Record<string, boolean>;
    admins: { id: string; displayName: string; mfaEnabled: boolean }[];
    flaggedOrders: { id: string; orderNumber: string; totalKes: number; shippingCounty: string; fraudScore: number; fraudFlags: string[]; status: string }[];
    totalConsentLogs: number;
  } | null>(null);
  const [partialAmountByDispute, setPartialAmountByDispute] = useState<Record<string, string>>({});

  // Settings form
  const [commissionPct, setCommissionPct] = useState('5');
  const [inspectionHours, setInspectionHours] = useState('24');
  const [acceptanceHours, setAcceptanceHours] = useState('24');
  const [dispatchHours, setDispatchHours] = useState('72');

  const loadOverview = () => {
    if (user?.role === 'admin') {
      apiFetch<AdminOverview>('/api/admin/overview')
        .then((res) => {
          setData(res);
          if (res.platformSettings) {
            setCommissionPct(String(Number((res.platformSettings.commissionRate * 100).toFixed(2))));
            setInspectionHours(String(res.platformSettings.inspectionWindowHours));
            setAcceptanceHours(String(res.platformSettings.sellerAcceptanceDeadlineHours));
            setDispatchHours(String(res.platformSettings.sellerDispatchDeadlineHours));
          }
        })
        .catch(() => setData(null));

      apiFetch<{ ledgerEntries: FinancialLedgerEntry[] }>('/api/admin/finance')
        .then((f) => setLedger(f.ledgerEntries || []))
        .catch(() => setLedger([]));

      apiFetch<NonNullable<typeof securityOverview>>('/api/admin/security-overview')
        .then(setSecurityOverview)
        .catch(() => setSecurityOverview(null));
    }
  };

  useEffect(() => {
    loadOverview();
  }, [user]);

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

  const resolveDispute = async (
    id: string,
    resolution: 'full_refund' | 'partial_refund' | 'release_seller_payout' | 'return_and_refund' | 'further_investigation'
  ) => {
    try {
      const partialRaw = Number(partialAmountByDispute[id]);
      await apiFetch(`/api/admin/disputes/${id}/resolve`, {
        method: 'PATCH',
        json: {
          resolution,
          notes: `Admin decision: ${resolution.replace(/_/g, ' ')}.`,
          ...(resolution === 'partial_refund' && Number.isFinite(partialRaw) && partialRaw > 0
            ? { refundAmountKes: Math.round(partialRaw) }
            : {}),
        },
      });
      toast(`Dispute updated (${resolution.replace(/_/g, ' ')}).`, 'success');
      loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to resolve dispute.', 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const rate = Number(commissionPct) / 100;
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        json: {
          commissionRate: rate,
          inspectionWindowHours: Number(inspectionHours),
          sellerAcceptanceDeadlineHours: Number(acceptanceHours),
          sellerDispatchDeadlineHours: Number(dispatchHours),
        },
      });
      toast('Platform commerce settings updated.', 'success');
      loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    }
  };

  const handleCheckDeadlines = async () => {
    try {
      const res = await apiFetch<{ escalatedCount: number }>('/api/admin/sub-orders/check-deadlines', {
        method: 'POST',
      });
      toast(`Checked deadlines. ${res.escalatedCount} overdue shipment(s) escalated (no funds auto-released).`, 'info');
      loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Deadline check failed.', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const token = getApiToken();
      const res = await fetch('/api/admin/finance/export.csv', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kladi-financial-ledger.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast('Financial ledger exported.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to export CSV.', 'error');
    }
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
      <div className="max-w-xl mx-auto px-4 py-20 text-center kladi-glass-medium rounded-2xl my-12 p-10">
        <h1 className="font-display text-3xl text-[#3A4B41] mb-3">Page Not Available</h1>
        <p className="text-sm text-[#5C655F] mb-6">
          This area is restricted to authorized administrators.
        </p>
        <Link to="/" className="inline-block border border-[#3A4B41] text-[#3A4B41] px-6 py-2.5 text-sm hover:bg-[#EFECE3]">
          Return to KLADI
        </Link>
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

  const fin = data.financialSummary;
  const disputes = data.disputes || [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="border-b border-[#DDD8CB] pb-5">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">RBAC Protected</p>
        <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41]">KLADI Admin Console</h1>
        <p className="text-xs text-[#5C655F] mt-2">{data.persistence.note}</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">GMV (Paid Orders)</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{formatKes(data.stats.gmvKes)}</p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Pending Sellers</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{data.stats.pendingSellers}</p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Pending Products</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">{data.stats.pendingProducts}</p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Disputes / Refunds / Payouts</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41]">
            {data.stats.openDisputes || 0} / {data.stats.pendingRefunds} / {data.stats.pendingPayouts}
          </p>
        </div>
      </div>

      {/* Financial Summary & Controls */}
      {fin && (
        <section className="kladi-glass-medium rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl text-[#3A4B41]">Financial Overview (GMV vs Net Revenue)</h2>
              <p className="text-xs text-[#5C655F]">
                Commission rate: {(fin.commissionRate * 100).toFixed(1)}% on product subtotal only · Sandbox simulation active
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={handleCheckDeadlines} className="border border-[#3A4B41] text-[#3A4B41] px-3 py-1.5 text-xs hover:bg-[#EFECE3]">
                Check Overdue Deadlines
              </button>
              <button onClick={handleExportCsv} className="bg-[#3A4B41] text-[#F7F5EF] px-3 py-1.5 text-xs hover:bg-[#2B3830]">
                Export Ledger CSV
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Completed Sales</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.totalCompletedSalesKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">KLADI Net Revenue</p>
              <p className="text-base tabular-nums font-medium text-[#3A4B41] mt-0.5">{formatKes(fin.netPlatformRevenueKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Pending Commission</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.pendingCommissionKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Held Awaiting Delivery</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.fundsAwaitingDeliveryKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Under Dispute</p>
              <p className="text-base tabular-nums font-medium text-[#6F2929] mt-0.5">{formatKes(fin.fundsUnderDisputeKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Seller Payables</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.sellerPayableBalancesKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Completed Payouts</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.totalCompletedPayoutsKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Refunds</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.totalRefundsKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Delivery Fees</p>
              <p className="text-base tabular-nums font-medium text-[#222B26] mt-0.5">{formatKes(fin.deliveryChargesKes)}</p>
            </div>
            <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-3">
              <p className="text-[#5C655F] uppercase tracking-[0.08em]">Total Commission Earned</p>
              <p className="text-base tabular-nums font-medium text-[#3A4B41] mt-0.5">{formatKes(fin.totalKladiCommissionKes)}</p>
            </div>
          </div>
        </section>
      )}

      {/* Integration Readiness Table */}
      <section className="kladi-glass-medium rounded-2xl p-6">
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
        <section className="kladi-glass-medium rounded-2xl p-6 space-y-3">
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

        <section className="kladi-glass-medium rounded-2xl p-6 space-y-3">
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

        <section className="kladi-glass-medium rounded-2xl p-6 space-y-3">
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

        <section className="kladi-glass-medium rounded-2xl p-6 space-y-3">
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

        {/* Disputes Queue */}
        <section className="kladi-glass-medium rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-2xl text-[#3A4B41]">Disputes ({disputes.length})</h2>
          {disputes.length === 0 ? (
            <p className="text-xs text-[#5C655F]">No disputes recorded.</p>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="border-b border-[#DDD8CB] pb-3 space-y-2 text-xs">
                <p className="font-medium text-[#222B26]">
                  {d.subOrderNumber} · {d.category.replace(/_/g, ' ')} · <span className="uppercase">{d.status.replace(/_/g, ' ')}</span>
                </p>
                <p className="text-[#5C655F]">{d.description}</p>
                {d.sellerResponse && <p className="text-[#3A4B41]">Seller: {d.sellerResponse}</p>}
                {(d.status === 'open' || d.status === 'under_review') && (
                  <div className="flex flex-wrap gap-1.5 items-center pt-1">
                    <button onClick={() => resolveDispute(d.id, 'full_refund')} className="border border-[#6F2929] text-[#6F2929] px-2 py-1">Full Refund</button>
                    <input
                      type="number"
                      min="1"
                      placeholder="Partial KES"
                      value={partialAmountByDispute[d.id] || ''}
                      onChange={(e) => setPartialAmountByDispute((prev) => ({ ...prev, [d.id]: e.target.value }))}
                      className="border border-[#DDD8CB] px-2 py-1 w-24 bg-[#F7F5EF]"
                    />
                    <button onClick={() => resolveDispute(d.id, 'partial_refund')} className="border border-[#3A4B41] text-[#3A4B41] px-2 py-1">Partial Refund</button>
                    <button onClick={() => resolveDispute(d.id, 'release_seller_payout')} className="bg-[#3A4B41] text-[#F7F5EF] px-2 py-1">Release Seller</button>
                    <button onClick={() => resolveDispute(d.id, 'further_investigation')} className="border border-[#DDD8CB] px-2 py-1">Investigate</button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        {/* Platform Commerce Settings */}
        <form onSubmit={handleSaveSettings} className="kladi-glass-medium rounded-2xl p-6 space-y-3 h-fit">
          <h2 className="font-display text-2xl text-[#3A4B41]">Platform Commerce Settings</h2>
          <p className="text-xs text-[#5C655F]">
            Applies to future orders only. Existing orders keep their commission rate snapshot.
          </p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[#5C655F] uppercase tracking-[0.08em] mb-1">Commission (%)</label>
              <input type="number" step="0.1" min="0" max="50" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="w-full border border-[#DDD8CB] px-2.5 py-1.5 bg-[#F7F5EF]" />
            </div>
            <div>
              <label className="block text-[#5C655F] uppercase tracking-[0.08em] mb-1">Inspection Window (h)</label>
              <input type="number" min="1" max="336" value={inspectionHours} onChange={(e) => setInspectionHours(e.target.value)} className="w-full border border-[#DDD8CB] px-2.5 py-1.5 bg-[#F7F5EF]" />
            </div>
            <div>
              <label className="block text-[#5C655F] uppercase tracking-[0.08em] mb-1">Seller Accept (h)</label>
              <input type="number" min="1" max="168" value={acceptanceHours} onChange={(e) => setAcceptanceHours(e.target.value)} className="w-full border border-[#DDD8CB] px-2.5 py-1.5 bg-[#F7F5EF]" />
            </div>
            <div>
              <label className="block text-[#5C655F] uppercase tracking-[0.08em] mb-1">Seller Dispatch (h)</label>
              <input type="number" min="1" max="336" value={dispatchHours} onChange={(e) => setDispatchHours(e.target.value)} className="w-full border border-[#DDD8CB] px-2.5 py-1.5 bg-[#F7F5EF]" />
            </div>
          </div>
          <button type="submit" className="bg-[#3A4B41] text-[#F7F5EF] px-4 py-2 text-xs font-medium">
            Save Commerce Settings
          </button>
        </form>
      </div>

      {/* Financial Ledger */}
      <section className="kladi-glass-medium rounded-2xl p-6">
        <h2 className="font-display text-2xl text-[#3A4B41] mb-3">Financial Ledger (Recent)</h2>
        <div className="max-h-60 overflow-y-auto text-xs space-y-1.5">
          {ledger.length === 0 ? (
            <p className="text-[#5C655F]">No ledger entries recorded yet.</p>
          ) : (
            ledger.map((l) => (
              <div key={l.id} className="flex flex-wrap justify-between gap-2 border-b border-[#DDD8CB]/40 pb-1">
                <span className="text-[#222B26]">
                  <strong className="uppercase">{l.type.replace(/_/g, ' ')}</strong> · {l.description}
                  {l.isSimulated ? ' (sandbox)' : ''}
                </span>
                <span className="tabular-nums text-[#3A4B41]">
                  {l.direction === 'debit' ? '−' : '+'}{formatKes(l.amountKes)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Security, 2FA & Fraud Monitoring */}
      {securityOverview && (
        <section className="kladi-liquid-glass rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl text-[#3A4B41]">Security, 2FA &amp; Fraud Monitoring</h2>
              <p className="text-xs text-[#4A534E]">
                Consent logs recorded: <strong className="tabular-nums">{securityOverview.totalConsentLogs}</strong> · Flagged orders: <strong className="tabular-nums">{securityOverview.flaggedOrders.length}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const snap = await apiFetch<Record<string, unknown>>('/api/admin/backups/export', { method: 'POST' });
                  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `kladi-encrypted-backup-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  toast('Encrypted backup snapshot exported.', 'success');
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Unable to export backup.', 'error');
                }
              }}
              className="bg-[#3A4B41] text-[#F7F5EF] px-4 py-2 text-xs rounded-md hover:bg-[#2B3830]"
            >
              Export Encrypted Backup
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white/80 border border-[#DDD8CB] rounded-lg p-3.5 space-y-1">
              <p className="font-semibold text-[#2B3830] uppercase tracking-[0.08em]">Security Controls</p>
              <p>CSP &amp; HTTPS HSTS: <strong>Active</strong></p>
              <p>PCI Offloading: <strong>No cards stored</strong></p>
              <p>Turnstile Bot Protection: <strong>{securityOverview.controls.turnstileConfigured ? 'Active' : 'Unconfigured'}</strong></p>
              <p>Admin MFA Enforced: <strong>{securityOverview.controls.requireAdminMfa ? 'Yes' : 'Optional (env)'}</strong></p>
              <p>Dedicated PII Key: <strong>{securityOverview.controls.piiEncryptionKeyConfigured ? 'Configured' : 'Dev Fallback'}</strong></p>
            </div>
            <div className="bg-white/80 border border-[#DDD8CB] rounded-lg p-3.5 space-y-1">
              <p className="font-semibold text-[#2B3830] uppercase tracking-[0.08em]">Administrator 2FA</p>
              {securityOverview.admins.map((a) => (
                <p key={a.id} className="flex justify-between">
                  <span>{a.displayName}</span>
                  <strong className={a.mfaEnabled ? 'text-[#3A4B41]' : 'text-[#8C3B3B]'}>
                    {a.mfaEnabled ? '2FA On' : '2FA Off'}
                  </strong>
                </p>
              ))}
            </div>
            <div className="bg-white/80 border border-[#DDD8CB] rounded-lg p-3.5 space-y-1">
              <p className="font-semibold text-[#2B3830] uppercase tracking-[0.08em]">Flagged Orders</p>
              {securityOverview.flaggedOrders.length === 0 ? (
                <p className="text-[#4A534E]">No high-risk velocity or spike orders.</p>
              ) : (
                securityOverview.flaggedOrders.slice(0, 5).map((o) => (
                  <p key={o.id} className="text-[#6F2929]">
                    <strong>{o.orderNumber}</strong> · Score {o.fraudScore} ({o.fraudFlags.join(', ')})
                  </p>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {/* Audit Logs */}
      <section className="kladi-glass-medium rounded-2xl p-6">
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
