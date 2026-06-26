import { useQuery } from '@tanstack/react-query';
import { getPilotSummary, getRefundRiskSummary, runReconciliation } from '../services/api';
import { useState } from 'react';

export default function DashboardPage() {
  const pilotQ = useQuery({ queryKey: ['pilot-summary'], queryFn: getPilotSummary });
  const riskQ = useQuery({ queryKey: ['refund-risk'], queryFn: getRefundRiskSummary });
  const [reconciling, setReconciling] = useState(false);
  const [reconMsg, setReconMsg] = useState('');

  const handleReconcile = async () => {
    setReconciling(true);
    setReconMsg('');
    try {
      const res = await runReconciliation();
      setReconMsg(`Done. Late-confirmed: ${(res.data as Record<string, unknown>).lateConfirmed ?? 0}`);
    } catch {
      setReconMsg('Reconciliation failed.');
    } finally {
      setReconciling(false);
    }
  };

  const pilot = pilotQ.data?.data as Record<string, unknown> | undefined;
  const risk = riskQ.data?.data as Record<string, unknown> | undefined;

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>Dashboard</h1>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 32 }}>
        <StatCard title="Total Delivered Orders" value={String(pilot?.totalOrders ?? '—')} />
        <StatCard
          title="Positive Margin %"
          value={pilot?.positiveMarginPct != null ? `${pilot.positiveMarginPct}%` : '—'}
          highlight={pilot?.meetsTarget === true ? 'green' : pilot?.meetsTarget === false ? 'red' : undefined}
        />
        <StatCard
          title="Avg Contribution Margin"
          value={pilot?.avgContributionMargin != null ? `ETB ${pilot.avgContributionMargin}` : '—'}
        />
        <StatCard title="Pilot Target" value="≥ 70% positive" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: 18 }}>Refund Risk Today</h2>
          {riskQ.isLoading ? <p>Loading...</p> : (
            <pre style={{ fontSize: 12, overflow: 'auto' }}>
              {JSON.stringify(risk, null, 2)}
            </pre>
          )}
        </div>

        <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: 18 }}>Manual Reconciliation</h2>
          <p style={{ color: '#555', marginBottom: 16 }}>
            Re-queries PAYMENT_FAILED, EXPIRED, and UNKNOWN intents from the last 24 hours.
            This runs automatically every 2 hours and at 23:59.
          </p>
          {reconMsg && <p style={{ color: '#333', marginBottom: 12 }}>{reconMsg}</p>}
          <button
            onClick={handleReconcile} disabled={reconciling}
            style={{
              padding: '8px 20px', background: '#1a237e', color: '#fff',
              border: 'none', borderRadius: 4, cursor: reconciling ? 'not-allowed' : 'pointer',
            }}
          >
            {reconciling ? 'Running...' : 'Run Now'}
          </button>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, highlight }: { title: string; value: string; highlight?: 'green' | 'red' }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 8, padding: 20,
      boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
      borderLeft: highlight ? `4px solid ${highlight === 'green' ? '#4caf50' : '#f44336'}` : '4px solid #1a237e',
    }}>
      <div style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>{title}</div>
      <div style={{ fontSize: 28, fontWeight: 'bold', color: highlight ?? '#333' }}>{value}</div>
    </div>
  );
}
