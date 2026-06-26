import { useQuery } from '@tanstack/react-query';
import { getAllOrders } from '../services/api';

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  createdAt: string;
  restaurant: { name: string };
}

export default function OrdersPage() {
  const ordersQ = useQuery({
    queryKey: ['orders-admin'],
    queryFn: () => getAllOrders().then(res => res.data as { data: Order[] }),
  });

  const STATUS_COLORS: Record<string, string> = {
    DELIVERED: '#2e7d32',
    PAYMENT_FAILED: '#c62828',
    CANCELLED: '#c62828',
    EXPIRED: '#c62828',
    CONFIRMED: '#1565c0',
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
              </tr>
            </thead>
            <tbody>
              {(ordersQ.data?.data ?? []).map((o) => (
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
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
