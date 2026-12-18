import { Result } from 'antd';
import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Spin } from 'antd';
import { MainLayout } from '../layouts/MainLayout';
import LoginPage from '../pages/LoginPage';
import type { Role } from '../types';
import { RequireAuth, RequireRole } from './guards';

const DashboardPage = lazy(() => import('../pages/DashboardPage'));
const LiveTrackingPage = lazy(() => import('../pages/LiveTrackingPage'));
const TripsPage = lazy(() => import('../pages/TripsPage'));
const JourneyPage = lazy(() => import('../pages/JourneyPage'));
const VehiclesPage = lazy(() => import('../pages/VehiclesPage'));
const DriversPage = lazy(() => import('../pages/DriversPage'));
const DevicesPage = lazy(() => import('../pages/DevicesPage'));
const ReportsPage = lazy(() => import('../pages/ReportsPage'));
const UsersPage = lazy(() => import('../pages/UsersPage'));
const SettingsPage = lazy(() => import('../pages/SettingsPage'));
const SqlConsolePage = lazy(() => import('../pages/SqlConsolePage'));

const page = (el: ReactNode, roles?: Role[]) => (
  <Suspense fallback={<div className="flex justify-center p-20"><Spin size="large" /></div>}>
    {roles ? <RequireRole roles={roles}>{el}</RequireRole> : el}
  </Suspense>
);

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <MainLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: page(<DashboardPage />) },
      { path: 'tracking', element: page(<LiveTrackingPage />, ['ADMIN', 'DISPATCHER']) },
      { path: 'trips', element: page(<TripsPage />) },
      { path: 'journeys', element: page(<JourneyPage />) },
      { path: 'vehicles', element: page(<VehiclesPage />, ['ADMIN', 'DISPATCHER']) },
      { path: 'drivers', element: page(<DriversPage />, ['ADMIN', 'DISPATCHER']) },
      { path: 'devices', element: page(<DevicesPage />, ['ADMIN']) },
      { path: 'reports', element: page(<ReportsPage />, ['ADMIN']) },
      { path: 'users', element: page(<UsersPage />, ['ADMIN']) },
      { path: 'sql', element: page(<SqlConsolePage />, ['ADMIN']) },
      { path: 'settings', element: page(<SettingsPage />) },
      { path: '*', element: <Result status="404" title="404" subTitle="Trang không tồn tại" /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
