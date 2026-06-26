import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getKillSwitchHistory, enableKillSwitch, disableKillSwitch } from '../services/api';

interface KsRecord {
  id: string;
  adminId: string;
  reason: string;
  newState: boolean;
  startedAt: string;
  endedAt: string | null;
  customerFacingMessage: string | null;
}

export default function KillSwitchPage() {
  const qc = useQueryClient();
  const historyQ = useQuery<{ data: KsRecord[] }>({
    queryKey: ['ks-history'],
    queryFn: getKillSwitchHistory,
  });

  const [reason, setReason] = useState('');
  const [customerMsg, setCustomerMsg] = useState('');
  const [actionError, setActionError] = useState('');

  const isKilled = (historyQ.data?.data ?? []).some(
    (r) => r.newState === true && !r.endedAt,
  );

  const enableMut = useMutation({
    mutationFn: () => enableKillSwitch(reason, customerMsg || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ks-history'] });
      setReason('');
      setCustomerMsg('');
    },
    onError: () => setActionError('Failed to enable kill switch.'),
  });

  const disableMut = useMutation({
    mutationFn: () => disableKillSwitch(reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ks-history'] });
      setReason('');
    },
    onError: () => setActionError('Failed to disable kill switch.'),
  });

  return (
    <div>
      <h1 style={{ margin: '0 0 24px' }}>eBirr Kill Switch</h1>

      <div style={{ background: '#fff', borderRadius: 8, padding: 24, marginBottom: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
          <div style={{
            width: 16, height: 16, borderRadius: '50%',
            background: isKilled ? '#f44336' : '#4caf50',
          }} />
          <span style={{ fontSize: 18, fontWeight: 'bold' }}>
            eBirr Payments: {isKilled ? 'BLOCKED' : 'ACTIVE'}
          </span>
        </div>

        <p style={{ color: '#555', marginBottom: 16 }}>
          When the kill switch is enabled, customers cannot initiate new payments.
          Browsing and existing paid orders continue. All actions are audited.
        </p>

        {actionError && <p style={{ color: 'red' }}>{actionError}</p>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 480 }}>
          <input
            placeholder="Reason (required)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ padding: '8px 12px', border: '1px solid #ddd', borderRadius: 4 }}
          />
          {!isKilled && (
            <textarea
              placeholder="Customer-facing message (optional)"
              value={customerMsg}
              onChange={(e) => setCustomerMsg(e.target.value)}
              rows={2}
              style={{ padding: '8px 12px', border: '1px solid #ddd', borderRadius: 4 }}
            />
          )}
          {isKilled ? (
            <button
              onClick={() => disableMut.mutate()}
              disabled={!reason || disableMut.isPending}
              style={{
                padding: '10px 24px', background: '#4caf50', color: '#fff',
                border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold',
              }}
            >
              {disableMut.isPending ? 'Restoring...' : 'Restore eBirr Payments'}
            </button>
          ) : (
            <button
              onClick={() => enableMut.mutate()}
              disabled={!reason || enableMut.isPending}
              style={{
                padding: '10px 24px', background: '#f44336', color: '#fff',
                border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold',
              }}
            >
              {enableMut.isPending ? 'Enabling...' : 'Block eBirr Payments'}
            </button>
          )}
        </div>
      </div>

      <div style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        <h2 style={{ margin: '0 0 16px', fontSize: 18 }}>History</h2>
        {historyQ.isLoading ? <p>Loading...</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #eee' }}>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Action</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Reason</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Started</th>
                <th style={{ textAlign: 'left', padding: '8px 0' }}>Ended</th>
              </tr>
            </thead>
            <tbody>
              {(historyQ.data?.data ?? []).map((r) => (
                <tr key={r.id} style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ padding: '10px 0' }}>
                    <span style={{
                      padding: '2px 8px', borderRadius: 8, fontSize: 12,
                      background: r.newState ? '#fce4ec' : '#e8f5e9',
                      color: r.newState ? '#c62828' : '#2e7d32',
                    }}>
                      {r.newState ? 'KILLED' : 'RESTORED'}
                    </span>
                  </td>
                  <td style={{ padding: '10px 0', color: '#555' }}>{r.reason}</td>
                  <td style={{ padding: '10px 0' }}>{new Date(r.startedAt).toLocaleString()}</td>
                  <td style={{ padding: '10px 0' }}>{r.endedAt ? new Date(r.endedAt).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
