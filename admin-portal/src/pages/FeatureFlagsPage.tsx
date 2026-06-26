import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getFeatureFlags, toggleFeatureFlag } from '../services/api';

interface Flag { name: string; isEnabled: boolean; description: string }

export default function FeatureFlagsPage() {
  const qc = useQueryClient();
  const flagsQ = useQuery<{ data: Flag[] }>({ queryKey: ['feature-flags'], queryFn: getFeatureFlags });
  const toggleMutation = useMutation({
    mutationFn: ({ name, isEnabled }: { name: string; isEnabled: boolean }) =>
      toggleFeatureFlag(name, isEnabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feature-flags'] }),
  });

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>Feature Flags</h1>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        {flagsQ.isLoading ? (
          <p>Loading...</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #eee' }}>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Flag</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Description</th>
                <th style={{ textAlign: 'center', padding: '8px 0' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '8px 0' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {(flagsQ.data?.data ?? []).map((flag) => (
                <tr key={flag.name} style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ padding: '12px 0', fontFamily: 'monospace', fontSize: 13 }}>{flag.name}</td>
                  <td style={{ padding: '12px 0', color: '#555' }}>{flag.description}</td>
                  <td style={{ padding: '12px 0', textAlign: 'center' }}>
                    <span style={{
                      padding: '2px 10px', borderRadius: 12, fontSize: 12,
                      background: flag.isEnabled ? '#e8f5e9' : '#fce4ec',
                      color: flag.isEnabled ? '#2e7d32' : '#c62828',
                    }}>
                      {flag.isEnabled ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 0', textAlign: 'right' }}>
                    <button
                      onClick={() => toggleMutation.mutate({ name: flag.name, isEnabled: !flag.isEnabled })}
                      disabled={toggleMutation.isPending}
                      style={{
                        padding: '4px 16px', borderRadius: 4, cursor: 'pointer', border: 'none',
                        background: flag.isEnabled ? '#f44336' : '#4caf50', color: '#fff', fontSize: 13,
                      }}
                    >
                      {flag.isEnabled ? 'Disable' : 'Enable'}
                    </button>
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
