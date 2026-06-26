import { useQuery } from '@tanstack/react-query';
import { getRefundRiskSummary } from '../services/api';

interface AdminRisk {
  adminId: string;
  count: number;
  flagged: boolean;
}

interface RiskSummary {
  adminSummary: AdminRisk[];
  suspiciousRefunds: Array<{ orderId: string; reason: string }>;
  totalToday: number;
}

export default function RefundsPage() {
  const riskQ = useQuery({
    queryKey: ['refund-risk'],
    queryFn: () => getRefundRiskSummary().then(res => res.data as { data: RiskSummary }),
  });

  const risk = riskQ.data?.data;

  return (
    <div>
      <h1 style={{ margin: '0 0 8px' }}>Refunds & Risk</h1>
      <p style={{ color: '#666', margin: '0 0 24px' }}>Daily refund risk summary for SUPER_ADMIN review.</p>

      {riskQ.isLoading ? <p>Loading...</p> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
              <div style={{ fontSize: 13, color: '#666' }}>Total Refunds Today</div>
              <div style={{ fontSize: 32, fontWeight: 'bold' }}>{risk?.totalToday ?? 0}</div>
            </div>
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', borderLeft: '4px solid #f44336' }}>
              <div style={{ fontSize: 13, color: '#666' }}>Flagged Admins</div>
              <div style={{ fontSize: 32, fontWeight: 'bold', color: '#f44336' }}>
                {risk?.adminSummary.filter((a) => a.flagged).length ?? 0}
              </div>
            </div>
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', borderLeft: '4px solid #ff9800' }}>
              <div style={{ fontSize: 13, color: '#666' }}>Suspicious Refunds</div>
              <div style={{ fontSize: 32, fontWeight: 'bold', color: '#ff9800' }}>
                {risk?.suspiciousRefunds.length ?? 0}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
              <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Admin Activity Today</h2>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #eee' }}>
                    <th style={{ textAlign: 'left', padding: '6px 0' }}>Admin ID</th>
                    <th style={{ textAlign: 'right', padding: '6px 0' }}>Count</th>
                    <th style={{ textAlign: 'right', padding: '6px 0' }}>Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {(risk?.adminSummary ?? []).map((a) => (
                    <tr key={a.adminId} style={{ borderBottom: '1px solid #f0f0f0' }}>
                      <td style={{ padding: '8px 0', fontFamily: 'monospace', fontSize: 12 }}>{a.adminId.slice(0, 12)}…</td>
                      <td style={{ padding: '8px 0', textAlign: 'right' }}>{a.count}</td>
                      <td style={{ padding: '8px 0', textAlign: 'right' }}>
                        {a.flagged && <span style={{ color: '#f44336', fontWeight: 'bold' }}>⚠ FLAG</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
              <h2 style={{ margin: '0 0 16px', fontSize: 16 }}>Suspicious Refunds</h2>
              {(risk?.suspiciousRefunds ?? []).length === 0 ? (
                <p style={{ color: '#888' }}>No suspicious refunds today.</p>
              ) : (
                <ul style={{ margin: 0, padding: '0 0 0 16px' }}>
                  {risk?.suspiciousRefunds.map((r, i) => (
                    <li key={i} style={{ marginBottom: 8 }}>
                      <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.orderId.slice(0, 12)}…</span>
                      {' — '}
                      <span style={{ color: '#f44336' }}>{r.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
