import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAllOrders, updateOrderStatusAsAdmin } from '../services/api';

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  createdAt: string;
  restaurant: { name: string };
}

const ADMIN_TRANSITIONS: Record<string, string[]> = {
  CONFIRMED: ['RESTAURANT_NOTIFIED', 'RESTAURANT_PREPARING', 'REJECTED_BY_RESTAURANT'],
  RESTAURANT_NOTIFIED: ['RESTAURANT_PREPARING', 'REJECTED_BY_RESTAURANT'],
  RESTAURANT_PREPARING: ['READY_FOR_PICKUP', 'REJECTED_BY_RESTAURANT'],
  READY_FOR_PICKUP: ['REJECTED_BY_RESTAURANT'],
  REJECTED_BY_RESTAURANT: ['REFUND_REQUIRED'],
};

const STATUS_LABEL: Record<string, string> = {
  RESTAURANT_NOTIFIED: 'Mark Notified',
  RESTAURANT_PREPARING: 'Mark Preparing',
  READY_FOR_PICKUP: 'Mark Ready',
  REJECTED_BY_RESTAURANT: 'Reject',
  REFUND_REQUIRED: 'Require Refund',
};

export default function OrdersPage() {
  const qc = useQueryClient();
  const ordersQ = useQuery({
    queryKey: ['orders-admin'],
    queryFn: () => getAllOrders().then(res => res.data as { data: Order[] }),
  });

  const statusMut = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: string }) =>
      updateOrderStatusAsAdmin(orderId, status),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['orders-admin'] }); },
  });

  const STATUS_COLORS: Record<string, string> = {
    DELIVERED: '#2e7d32',
    PAYMENT_FAILED: '#c62828',
    CANCELLED: '#c62828',
    EXPIRED: '#c62828',
    REJECTED_BY_RESTAURANT: '#c62828',
    REFUND_REQUIRED: '#e65100',
    REFUND_PENDING: '#e65100',
    CONFIRMED: '#1565c0',
    RESTAURANT_NOTIFIED: '#1565c0',
    RESTAURANT_PREPARING: '#1565c0',
    READY_FOR_PICKUP: '#2e7d32',
    ON_THE_WAY: '#1565c0',
    PICKED_UP: '#1565c0',
  };

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>Orders</h1>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        {ordersQ.isLoading ? <p>Loading...</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #eee' }}>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Order #</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Restaurant</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '8px 0' }}>Total (ETB)</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Created</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(ordersQ.data?.data ?? []).map((o) => {
                const nextSteps = ADMIN_TRANSITIONS[o.status] ?? [];
                return (
                  <tr key={o.id} style={{ borderBottom: '1px solid #f0f0f0' }}>
                    <td style={{ padding: '10px 0', fontFamily: 'monospace' }}>{o.orderNumber}</td>
                    <td style={{ padding: '10px 0' }}>{o.restaurant.name}</td>
                    <td style={{ padding: '10px 0' }}>
                      <span style={{
                        padding: '2px 8px', borderRadius: 8, fontSize: 12,
                        background: '#f5f5f5',
                        color: STATUS_COLORS[o.status] ?? '#555',
                        fontWeight: 'bold',
                      }}>
                        {o.status}
                      </span>
                    </td>
                    <td style={{ padding: '10px 0', textAlign: 'right' }}>
                      {Number(o.totalAmount).toFixed(0)}
                    </td>
                    <td style={{ padding: '10px 0', color: '#666', fontSize: 12 }}>
                      {new Date(o.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: '10px 0' }}>
                      {nextSteps.map((s) => (
                        <button
                          key={s}
                          disabled={statusMut.isPending}
                          onClick={() => statusMut.mutate({ orderId: o.id, status: s })}
                          style={{
                            marginRight: 4, padding: '3px 8px', fontSize: 11,
                            cursor: 'pointer', borderRadius: 4, border: '1px solid #ccc',
                            background: s === 'REJECTED_BY_RESTAURANT' ? '#ffeaea' : s === 'REFUND_REQUIRED' ? '#fff3e0' : '#e3f2fd',
                            color: s === 'REJECTED_BY_RESTAURANT' ? '#c62828' : s === 'REFUND_REQUIRED' ? '#e65100' : '#1565c0',
                          }}
                        >
                          {STATUS_LABEL[s] ?? s}
                        </button>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
