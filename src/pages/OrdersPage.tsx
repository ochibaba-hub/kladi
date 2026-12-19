import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { OrderRecord } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export default function OrdersPage() {
  const { user } = useAuth();
  const { toast } = useCart();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');

  const loadOrders = () => {
    if (!user) return;
    setLoading(true);
    apiFetch<{ orders: OrderRecord[] }>('/api/orders')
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
        <div className="bg-white border border-[#DDD8CB] p-12 text-center">
          <p className="text-sm text-[#5C655F] mb-5">You have not placed any orders yet.</p>
          <Link to="/marketplace" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm">
            Shop Marketplace
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {orders.map((order) => (
            <div key={order.id} className="bg-white border border-[#DDD8CB] p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DDD8CB] pb-4">
                <div>
                  <h2 className="font-display text-2xl text-[#3A4B41]">{order.orderNumber}</h2>
                  <p className="text-xs text-[#5C655F]">
                    {new Date(order.createdAt).toLocaleString()} · {order.shippingCounty} ·{' '}
                    <span className="uppercase font-medium text-[#222B26]">{order.status.replace(/_/g, ' ')}</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg tabular-nums font-medium text-[#3A4B41]">{formatKes(order.totalKes)}</p>
                  {order.payment && (
                    <p className="text-xs text-[#5C655F]">
                      IntaSend {order.payment.providerEnv} · {order.payment.status}
                    </p>
                  )}
                </div>
              </div>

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

              {order.trackingCode && (
                <p className="text-xs text-[#3A4B41] bg-[#EFECE3] px-3 py-2">
                  Tracking Code: <strong>{order.trackingCode}</strong>
                </p>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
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
