import { useQuery } from '@tanstack/react-query';
import { getRestaurants } from '../services/api';

interface Restaurant {
  id: string;
  name: string;
  phone: string;
  address: string;
  isOpen: boolean;
  isActive: boolean;
  commissionRate: number;
}

export default function RestaurantsPage() {
  const restaurantsQ = useQuery<{ data: Restaurant[] }>({
    queryKey: ['restaurants'],
    queryFn: getRestaurants,
  });

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>Restaurants</h1>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        {restaurantsQ.isLoading ? <p>Loading...</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #eee' }}>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Name</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Phone</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Address</th>
                <th style={{ textAlign: 'center', padding: '8px 0' }}>Open</th>
                <th style={{ textAlign: 'center', padding: '8px 0' }}>Active</th>
                <th style={{ textAlign: 'right', padding: '8px 0' }}>Commission</th>
              </tr>
            </thead>
            <tbody>
              {(restaurantsQ.data?.data ?? []).map((r) => (
                <tr key={r.id} style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ padding: '10px 0', fontWeight: 500 }}>{r.name}</td>
                  <td style={{ padding: '10px 0', fontFamily: 'monospace', fontSize: 12 }}>{r.phone}</td>
                  <td style={{ padding: '10px 0', color: '#555' }}>{r.address}</td>
                  <td style={{ padding: '10px 0', textAlign: 'center' }}>
                    <span style={{ color: r.isOpen ? '#2e7d32' : '#c62828' }}>
                      {r.isOpen ? '●' : '○'}
                    </span>
                  </td>
                  <td style={{ padding: '10px 0', textAlign: 'center' }}>
                    <span style={{ color: r.isActive ? '#2e7d32' : '#c62828' }}>
                      {r.isActive ? '●' : '○'}
                    </span>
                  </td>
                  <td style={{ padding: '10px 0', textAlign: 'right' }}>
                    {(Number(r.commissionRate) * 100).toFixed(1)}%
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
