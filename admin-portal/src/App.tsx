import { Routes, Route, Navigate, Link, useNavigate } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import OrdersPage from './pages/OrdersPage';
import RefundsPage from './pages/RefundsPage';
import FeatureFlagsPage from './pages/FeatureFlagsPage';
import KillSwitchPage from './pages/KillSwitchPage';
import UnitEconomicsPage from './pages/UnitEconomicsPage';
import RestaurantsPage from './pages/RestaurantsPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('admin_jwt');
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Layout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const handleLogout = () => {
    localStorage.removeItem('admin_jwt');
    navigate('/login');
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <nav style={{
        width: 220, background: '#1a237e', color: '#fff', padding: '24px 0',
        display: 'flex', flexDirection: 'column', gap: 4,
      }}>
        <div style={{ padding: '0 20px 20px', fontWeight: 'bold', fontSize: 16 }}>
          Jigjiga Admin
        </div>
        {[
          ['/', 'Dashboard'],
          ['/orders', 'Orders'],
          ['/restaurants', 'Restaurants'],
          ['/refunds', 'Refunds & Risk'],
          ['/feature-flags', 'Feature Flags'],
          ['/kill-switch', 'Kill Switch'],
          ['/unit-economics', 'Unit Economics'],
        ].map(([path, label]) => (
          <Link
            key={path}
            to={path}
            style={{
              color: '#fff', textDecoration: 'none', padding: '10px 20px',
              opacity: 0.85, fontSize: 14,
            }}
          >
            {label}
          </Link>
        ))}
        <div style={{ flexGrow: 1 }} />
        <button
          onClick={handleLogout}
          style={{
            margin: '0 20px', padding: '8px 0', background: 'rgba(255,255,255,0.15)',
            border: 'none', color: '#fff', cursor: 'pointer', borderRadius: 4,
          }}
        >
          Logout
        </button>
      </nav>
      <main style={{ flexGrow: 1, padding: 24, overflowY: 'auto' }}>{children}</main>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <RequireAuth>
            <Layout>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/restaurants" element={<RestaurantsPage />} />
                <Route path="/refunds" element={<RefundsPage />} />
                <Route path="/feature-flags" element={<FeatureFlagsPage />} />
                <Route path="/kill-switch" element={<KillSwitchPage />} />
                <Route path="/unit-economics" element={<UnitEconomicsPage />} />
              </Routes>
            </Layout>
          </RequireAuth>
        }
      />
    </Routes>
  );
}
