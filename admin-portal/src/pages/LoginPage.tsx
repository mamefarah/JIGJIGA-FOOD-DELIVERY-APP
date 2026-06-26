import { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { login } from '../services/api';

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await login(email, password);
      const role = res.data.user.role;
      if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
        setError('Access denied. Admin role required.');
        return;
      }
      localStorage.setItem('admin_jwt', res.data.accessToken);
      navigate('/');
    } catch {
      setError('Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', background: '#f5f5f5',
    }}>
      <div style={{
        background: '#fff', borderRadius: 8, padding: 40, width: 360,
        boxShadow: '0 2px 16px rgba(0,0,0,0.1)',
      }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 24 }}>Jigjiga Admin</h1>
        <p style={{ margin: '0 0 24px', color: '#666' }}>Food Delivery Management</p>
        {error && <p style={{ color: 'red', margin: '0 0 16px' }}>{error}</p>}
        <form onSubmit={handleSubmit}>
          <label style={{ display: 'block', marginBottom: 16 }}>
            <span style={{ display: 'block', marginBottom: 4, fontWeight: 500 }}>Email</span>
            <input
              type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
              style={{ width: '100%', padding: '8px 12px', border: '1px solid #ddd', borderRadius: 4 }}
            />
          </label>
          <label style={{ display: 'block', marginBottom: 24 }}>
            <span style={{ display: 'block', marginBottom: 4, fontWeight: 500 }}>Password</span>
            <input
              type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              style={{ width: '100%', padding: '8px 12px', border: '1px solid #ddd', borderRadius: 4 }}
            />
          </label>
          <button
            type="submit" disabled={loading}
            style={{
              width: '100%', padding: '10px', background: '#1a237e', color: '#fff',
              border: 'none', borderRadius: 4, cursor: loading ? 'not-allowed' : 'pointer', fontSize: 16,
            }}
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
