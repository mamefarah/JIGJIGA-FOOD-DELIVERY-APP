import { useQuery } from '@tanstack/react-query';
import { getPilotSummary, getRollingWeekly } from '../services/api';

interface WeekRow { weekStart: string; avgMargin: number; orders: number; positive: boolean }

export default function UnitEconomicsPage() {
  const pilotQ = useQuery({ queryKey: ['pilot-summary'], queryFn: getPilotSummary });
  const weeklyQ = useQuery({ queryKey: ['rolling-weekly'], queryFn: () => getRollingWeekly(3) });

  const pilot = pilotQ.data?.data as Record<string, unknown> | undefined;
  const weekly = weeklyQ.data?.data as { weeks: WeekRow[]; postPilotTargetMet: boolean } | undefined;

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>Unit Economics</h1>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 32 }}>
        {[
          { label: 'Total Delivered', value: String(pilot?.totalOrders ?? '—') },
          { label: 'Positive Margin %', value: pilot?.positiveMarginPct != null ? `${pilot.positiveMarginPct}%` : '—', color: pilot?.meetsTarget ? '#4caf50' : '#f44336' },
          { label: 'Negative Margin', value: String(pilot?.negativeMarginCount ?? '—') },
          { label: 'Avg Margin (ETB)', value: pilot?.avgContributionMargin != null ? `${pilot.avgContributionMargin}` : '—' },
        ].map(({ label, value, color }) => (
          <div key={label} style={{
            background: '#fff', borderRadius: 8, padding: 20,
            boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
            borderLeft: `4px solid ${color ?? '#1a237e'}`,
          }}>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>{label}</div>
            <div style={{ fontSize: 26, fontWeight: 'bold', color: color ?? '#333' }}>{value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Post-Pilot Rolling 3-Week Check</h2>
        {weekly && (
          <span style={{
            padding: '2px 12px', borderRadius: 12, fontSize: 13,
            background: weekly.postPilotTargetMet ? '#e8f5e9' : '#fce4ec',
            color: weekly.postPilotTargetMet ? '#2e7d32' : '#c62828',
            fontWeight: 'bold',
          }}>
            {weekly.postPilotTargetMet ? 'Target Met' : 'Target NOT Met'}
          </span>
        )}
      </div>

      <div style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #eee' }}>
              <th style={{ textAlign: 'left', padding: '8px 0' }}>Week Starting</th>
              <th style={{ textAlign: 'right', padding: '8px 0' }}>Orders</th>
              <th style={{ textAlign: 'right', padding: '8px 0' }}>Avg Margin (ETB)</th>
              <th style={{ textAlign: 'center', padding: '8px 0' }}>Positive?</th>
            </tr>
          </thead>
          <tbody>
            {(weekly?.weeks ?? []).map((w) => (
              <tr key={w.weekStart} style={{ borderBottom: '1px solid #f0f0f0' }}>
                <td style={{ padding: '10px 0' }}>{w.weekStart}</td>
                <td style={{ padding: '10px 0', textAlign: 'right' }}>{w.orders}</td>
                <td style={{ padding: '10px 0', textAlign: 'right' }}>{w.avgMargin.toFixed(2)}</td>
                <td style={{ padding: '10px 0', textAlign: 'center' }}>
                  <span style={{ color: w.positive ? '#2e7d32' : '#c62828', fontWeight: 'bold' }}>
                    {w.orders === 0 ? '—' : w.positive ? '✓' : '✗'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
