/// <reference types="vite/client" />
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api/v1';

export const api = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('admin_jwt');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('admin_jwt');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  },
);

// Auth
export const login = (email: string, password: string) =>
  api.post<{ accessToken: string; user: { role: string } }>('/auth/login', { email, password });

// Feature flags
export const getFeatureFlags = () => api.get('/feature-flags');
export const toggleFeatureFlag = (name: string, isEnabled: boolean) =>
  api.patch(`/feature-flags/${name}`, { isEnabled });

// Kill switch
export const getKillSwitchHistory = () => api.get('/kill-switch/history');
export const enableKillSwitch = (reason: string, customerMessage?: string) =>
  api.post('/kill-switch/enable', { reason, customerMessage });
export const disableKillSwitch = (reason: string) =>
  api.post('/kill-switch/disable', { reason });

// Orders
export const getAllOrders = (params?: Record<string, string>) =>
  api.get('/orders/admin', { params });
export const getOrder = (id: string) => api.get(`/orders/${id}`);
export const assignRider = (orderId: string, riderUserId: string) =>
  api.post(`/orders/${orderId}/assign-rider`, { riderUserId });
export const updateOrderStatusAsAdmin = (orderId: string, status: string) =>
  api.patch(`/orders/${orderId}/admin-status`, { status });

// Refunds
export const getRefundRiskSummary = () => api.get('/refunds/risk-summary');
export const initiateRefund = (orderId: string, reason: string) =>
  api.post('/refunds', { orderId, reason });

// Reconciliation
export const runReconciliation = () => api.post('/reconciliation/run');

// Restaurants
export const getRestaurants = () => api.get('/restaurants');
export const createRestaurant = (data: Record<string, unknown>) =>
  api.post('/restaurants', data);

// Unit economics
export const getPilotSummary = () => api.get('/unit-economics/pilot-summary');
export const getRollingWeekly = (weeks?: number) =>
  api.get('/unit-economics/rolling-weekly', { params: { weeks } });
