import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DeliveryRecord, DisputeCategory, OrderRecord, SellerSubOrder } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

interface EnrichedSubOrder extends SellerSubOrder {
  delivery?: DeliveryRecord | null;
}

interface EnrichedOrder extends Omit<OrderRecord, 'subOrders'> {
  subOrders?: EnrichedSubOrder[];
}

const DISPUTE_CATEGORIES: Array<{ value: DisputeCategory; label: string }> = [
  { value: 'never_arrived', label: 'Item never arrived' },
  { value: 'never_dispatched', label: 'Seller never dispatched' },
  { value: 'wrong_item', label: 'Wrong item sent' },
  { value: 'damaged_item', label: 'Item arrived damaged' },
  { value: 'missing_items', label: 'Missing items' },
  { value: 'significantly_different', label: 'Significantly different from listing' },
  { value: 'suspected_fraud', label: 'Suspected fraud' },
  { value: 'other', label: 'Other issue' },
];

export default function OrdersPage() {
  const { user } = useAuth();
  const { toast } = useCart();
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [otpBySubOrder, setOtpBySubOrder] = useState<Record<string, { otp: string | null; expiresAt: string; usedAt: string | null }>>({});
  const [disputeSubOrderId, setDisputeSubOrderId] = useState<string | null>(null);
  const [disputeCategory, setDisputeCategory] = useState<DisputeCategory>('significantly_different');
  const [disputeDescription, setDisputeDescription] = useState('');
  const [disputeEvidence, setDisputeEvidence] = useState('');

  const loadOrders = () => {
    if (!user) return;
    setLoading(true);
    apiFetch<{ orders: EnrichedOrder[] }>('/api/orders')
      .then((res) => setOrders(res.orders))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOrders();
  }, [user]);

  const handleCancel = async (orderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, { method: 'POST' });
      toast('Order cancelled and stock restored.', 'info');
      loadOrders();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to cancel order.', 'error');
    }
  };

  const handleSimulatePayment = async (orderId: string, outcome: 'paid' | 'failed') => {
    try {
      const res = await apiFetch<{ note: string }>('/api/payments/sandbox/simulate', {
        method: 'POST',
        json: { orderId, outcome },
      });
      toast(res.note, outcome === 'paid' ? 'success' : 'info');
      loadOrders();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    }
  };

  const handleRevealOtp = async (orderId: string, subOrderId: string) => {
    try {
      const res = await apiFetch<{ otp: string | null; expiresAt: string; usedAt: string | null }>(
        `/api/orders/${orderId}/sub-orders/${subOrderId}/otp`
      );
      setOtpBySubOrder((prev) => ({ ...prev, [subOrderId]: res }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delivery OTP unavailable.', 'error');
    }
  };

  const handleConfirmReceipt = async (orderId: string, subOrderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/sub-orders/${subOrderId}/confirm-receipt`, {
        method: 'POST',
      });
      toast('Receipt confirmed. Funds released to seller (sandbox simulation).', 'success');
      loadOrders();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to confirm receipt.', 'error');
    }
  };

  const handleOpenDispute = async (subOrderId: string) => {
    if (disputeDescription.trim().length < 10) {
      toast('Please describe the issue (at least 10 characters).', 'error');
      return;
    }
    try {
      await apiFetch('/api/disputes', {
        method: 'POST',
        json: {
          subOrderId,
          category: disputeCategory,
          description: disputeDescription.trim(),
          evidence: disputeEvidence.trim() ? [disputeEvidence.trim()] : [],
        },
      });
      setDisputeSubOrderId(null);
      setDisputeDescription('');
      setDisputeEvidence('');
      toast('Dispute opened. This shipment’s funds are frozen pending admin review.', 'success');
      loadOrders();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not open dispute.', 'error');
    }
  };

  const handleRefund = async (orderId: string) => {
    if (refundReason.trim().length < 5) {
      toast('Please enter a brief reason (min 5 characters).', 'error');
      return;
    }
    try {
      await apiFetch(`/api/orders/${orderId}/refund`, {
        method: 'POST',
        json: { reason: refundReason.trim() },
      });
      setRefundOrderId(null);
      setRefundReason('');
      toast('Refund request submitted for admin review.', 'success');
      loadOrders();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to request refund.', 'error');
    }
  };

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Orders &amp; Tracking</h1>
        <p className="text-sm text-[#5C655F] mb-6">Sign in to inspect your receipts and order tracking.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41] border-b border-[#DDD8CB] pb-5 mb-8">
        Orders &amp; Tracking
      </h1>

      {loading ? (
        <div className="h-40 bg-[#EFECE3] animate-pulse" />
      ) : orders.length === 0 ? (
        <div className="kladi-glass-medium rounded-2xl p-12 text-center">
          <p className="text-sm text-[#5C655F] mb-5">You have not placed any orders yet.</p>
          <Link to="/marketplace" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm">
            Shop Marketplace
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {orders.map((order) => (
            <div key={order.id} className="kladi-glass-medium rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DDD8CB] pb-4">
                <div>
                  <h2 className="font-display text-2xl text-[#3A4B41]">{order.orderNumber}</h2>
                  <p className="text-xs text-[#5C655F]">
                    {new Date(order.createdAt).toLocaleString()} · {order.shippingCounty} ·{' '}
                    <span className="uppercase font-medium text-[#222B26]">{order.status.replace(/_/g, ' ')}</span>
                    {order.isSandbox ? ' · SANDBOX' : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg tabular-nums font-medium text-[#3A4B41]">{formatKes(order.totalKes)}</p>
                  {order.payment && (
                    <p className="text-xs text-[#5C655F]">
                      {order.payment.provider} ({order.payment.providerEnv}) · {order.payment.status}
                      {order.payment.mpesaReceiptNumber ? ` · Receipt ${order.payment.mpesaReceiptNumber}` : ''}
                    </p>
                  )}
                </div>
              </div>

              {/* Per-seller shipments with buyer protection controls */}
              {order.subOrders && order.subOrders.length > 0 ? (
                <div className="space-y-3">
                  {order.subOrders.map((so) => {
                    const otpInfo = otpBySubOrder[so.id];
                    const canProtect = ['paid', 'accepted', 'packed', 'ready_for_collection', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered'].includes(so.status);
                    return (
                      <div key={so.id} className="border border-[#DDD8CB] bg-[#F7F5EF] p-4 space-y-2.5">
                        <div className="flex flex-wrap justify-between gap-2 text-xs">
                          <div>
                            <span className="font-medium text-[#222B26]">{so.subOrderNumber}</span>{' '}
                            <span className="text-[#5C655F]">· {so.sellerShopName}</span>
                          </div>
                          <div className="uppercase text-[#3A4B41]">
                            {so.status.replace(/_/g, ' ')} · Hold: {so.holdingStatus.replace(/_/g, ' ')}
                          </div>
                        </div>

                        <div className="space-y-1">
                          {so.items.map((item) => (
                            <div key={item.id} className="flex justify-between text-sm">
                              <span>
                                {item.titleSnapshot} × {item.quantity} ({item.size}, {item.color})
                              </span>
                              <span className="tabular-nums">{formatKes(item.lineTotalKes)}</span>
                            </div>
                          ))}
                          <div className="flex justify-between text-xs text-[#5C655F]">
                            <span>Delivery fee (seller-managed)</span>
                            <span className="tabular-nums">{formatKes(so.deliveryFeeKes)}</span>
                          </div>
                        </div>

                        {so.delivery && (so.delivery.riderName || so.delivery.courierCompany || so.delivery.trackingNumber) && (
                          <div className="bg-[#EFECE3] border border-[#DDD8CB] px-3 py-2 text-xs text-[#222B26]">
                            <span className="uppercase tracking-[0.08em] text-[#5C655F] mr-1">
                              Seller-Managed Delivery (no live GPS):
                            </span>
                            {so.delivery.deliveryMethod.replace(/_/g, ' ')}
                            {so.delivery.riderName ? ` · Rider: ${so.delivery.riderName}` : ''}
                            {so.delivery.riderPhone ? ` (${so.delivery.riderPhone})` : ''}
                            {so.delivery.courierCompany ? ` · Courier: ${so.delivery.courierCompany}` : ''}
                            {so.delivery.trackingNumber ? ` · Ref: ${so.delivery.trackingNumber}` : ''}
                          </div>
                        )}

                        {so.inspectionEndsAt && so.status === 'delivered' && (
                          <p className="text-xs text-[#3A4B41]">
                            Inspection window ends: {new Date(so.inspectionEndsAt).toLocaleString()}
                          </p>
                        )}

                        {canProtect && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleRevealOtp(order.id, so.id)}
                              className="border border-[#3A4B41] text-[#3A4B41] px-3 py-1 text-xs hover:bg-[#EFECE3]"
                            >
                              {otpInfo ? 'Refresh Delivery OTP' : 'Show Delivery OTP'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmReceipt(order.id, so.id)}
                              className="bg-[#3A4B41] text-[#F7F5EF] px-3 py-1 text-xs hover:bg-[#2B3830]"
                            >
                              Confirm Receipt &amp; Release
                            </button>
                            <button
                              type="button"
                              onClick={() => setDisputeSubOrderId(disputeSubOrderId === so.id ? null : so.id)}
                              className="border border-[#6F2929] text-[#6F2929] px-3 py-1 text-xs hover:bg-[#6F2929] hover:text-white"
                            >
                              Open Dispute
                            </button>
                          </div>
                        )}

                        {otpInfo && (
                          <div className="kladi-glass-medium rounded-2xl px-3 py-2 text-xs text-[#222B26]">
                            {otpInfo.usedAt ? (
                              <span>Delivery OTP already verified on {new Date(otpInfo.usedAt).toLocaleString()}.</span>
                            ) : otpInfo.otp ? (
                              <span>
                                Your private Delivery OTP: <strong className="tracking-[0.2em] text-sm text-[#3A4B41]">{otpInfo.otp}</strong>{' '}
                                <span className="text-[#5C655F]">
                                  (Share only on handover · Expires {new Date(otpInfo.expiresAt).toLocaleString()})
                                </span>
                              </span>
                            ) : (
                              <span className="text-[#5C655F]">OTP unavailable.</span>
                            )}
                          </div>
                        )}

                        {disputeSubOrderId === so.id && (
                          <div className="border-t border-[#DDD8CB] pt-3 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <select
                                value={disputeCategory}
                                onChange={(e) => setDisputeCategory(e.target.value as DisputeCategory)}
                                className="border border-[#DDD8CB] px-3 py-1.5 text-xs bg-white"
                              >
                                {DISPUTE_CATEGORIES.map((c) => (
                                  <option key={c.value} value={c.value}>{c.label}</option>
                                ))}
                              </select>
                              <input
                                value={disputeEvidence}
                                onChange={(e) => setDisputeEvidence(e.target.value)}
                                placeholder="Evidence note or photo URL (optional)"
                                className="border border-[#DDD8CB] px-3 py-1.5 text-xs bg-white"
                              />
                            </div>
                            <textarea
                              rows={2}
                              value={disputeDescription}
                              onChange={(e) => setDisputeDescription(e.target.value)}
                              placeholder="Describe the issue clearly so KLADI can review and hold funds..."
                              className="w-full border border-[#DDD8CB] px-3 py-1.5 text-xs bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleOpenDispute(so.id)}
                              className="bg-[#6F2929] text-white px-4 py-1.5 text-xs"
                            >
                              Submit Dispute &amp; Freeze Funds
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex justify-between text-sm">
                      <span>
                        {item.titleSnapshot} × {item.quantity} ({item.size}, {item.color}) —{' '}
                        <span className="text-xs text-[#5C655F]">{item.fulfilmentStatus}</span>
                      </span>
                      <span className="tabular-nums">{formatKes(item.lineTotalKes)}</span>
                    </div>
                  ))}
                </div>
              )}

              {order.trackingCode && (
                <p className="text-xs text-[#3A4B41] bg-[#EFECE3] px-3 py-2">
                  Tracking Code: <strong>{order.trackingCode}</strong>
                </p>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                {order.status === 'pending_payment' && order.payment && order.payment.providerEnv === 'sandbox' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSimulatePayment(order.id, 'paid')}
                      className="bg-[#3A4B41] text-[#F7F5EF] px-4 py-1.5 text-xs hover:bg-[#2B3830]"
                    >
                      Simulate Paid (Sandbox)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSimulatePayment(order.id, 'failed')}
                      className="border border-[#6F2929] text-[#6F2929] px-4 py-1.5 text-xs hover:bg-[#6F2929] hover:text-white"
                    >
                      Simulate Failed
                    </button>
                  </>
                )}
                {order.status === 'pending_payment' && order.payment && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiFetch<{
                          payment: { status: string; mpesaReceiptNumber?: string | null };
                          orderStatus: string | null;
                        }>(`/api/payments/mpesa/status/${encodeURIComponent(order.payment!.providerRef)}?refresh=1`);
                        toast(
                          `Payment status: ${res.payment.status}${res.payment.mpesaReceiptNumber ? ` (${res.payment.mpesaReceiptNumber})` : ''}.`,
                          ['completed', 'secured'].includes(res.payment.status) ? 'success' : 'info'
                        );
                        loadOrders();
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Unable to check payment status.', 'error');
                      }
                    }}
                    className="border border-[#3A4B41] text-[#3A4B41] px-4 py-1.5 text-xs hover:bg-[#3A4B41] hover:text-[#F7F5EF] transition-colors"
                  >
                    Check Payment Status
                  </button>
                )}
                {order.status === 'pending_payment' && (
                  <button
                    type="button"
                    onClick={() => handleCancel(order.id)}
                    className="border border-[#6F2929] text-[#6F2929] px-4 py-1.5 text-xs hover:bg-[#6F2929] hover:text-white transition-colors"
                  >
                    Cancel Order
                  </button>
                )}
                {['paid', 'processing', 'shipped', 'delivered'].includes(order.status) && (
                  <button
                    type="button"
                    onClick={() => setRefundOrderId(refundOrderId === order.id ? null : order.id)}
                    className="border border-[#3A4B41] text-[#3A4B41] px-4 py-1.5 text-xs hover:bg-[#EFECE3]"
                  >
                    Request Refund
                  </button>
                )}
              </div>

              {refundOrderId === order.id && (
                <div className="border-t border-[#DDD8CB] pt-4 flex flex-col sm:flex-row gap-3">
                  <input
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Reason for refund request..."
                    className="flex-1 border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
                  />
                  <button
                    type="button"
                    onClick={() => handleRefund(order.id)}
                    className="bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 text-xs font-medium"
                  >
                    Submit Request
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
