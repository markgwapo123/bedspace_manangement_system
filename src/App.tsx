import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import {
  AuthErrorScreen,
  CompleteOnboardingCard,
  FullPageSpinner,
  GuestOnlyRoute,
  RequireActiveLandlordSubscription,
  RequireRole,
} from './components/auth/RouteGuards';
import { AppShell } from './components/layout/AppShell';
import { RoleShell } from './components/layout/RoleShell';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { getRoleHomePath } from './lib/auth';
import { AdminAnnouncementsPage } from './pages/admin/AdminAnnouncementsPage';
import { AdminAuditLogsPage } from './pages/admin/AdminAuditLogsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminLandlordsPage } from './pages/admin/AdminLandlordsPage';
import { AdminMonitoringPage } from './pages/admin/AdminMonitoringPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminTransactionsPage } from './pages/admin/AdminTransactionsPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterLandlordPage } from './pages/auth/RegisterLandlordPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OverviewPage } from './pages/OverviewPage';
import { PortalPlaceholderPage } from './pages/portal/PortalPlaceholderPage';
import { SystemStatusPage } from './pages/SystemStatusPage';

function RootEntry() {
  const { status, authContext } = useAuth();

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'error') return <AuthErrorScreen />;
  if (status === 'needs_onboarding') return <CompleteOnboardingCard />;
  if (status === 'authenticated' && authContext) {
    return <Navigate to={getRoleHomePath(authContext.user.role)} replace />;
  }
  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }
  return (
    <AppShell>
      <OverviewPage />
    </AppShell>
  );
}

function AdminLayout() {
  return (
    <RequireRole allowedRoles={['SUPER_ADMIN']}>
      <RoleShell role="SUPER_ADMIN">
        <Outlet />
      </RoleShell>
    </RequireRole>
  );
}

function LandlordLayout() {
  return (
    <RequireRole allowedRoles={['LANDLORD']}>
      <RoleShell role="LANDLORD">
        <Outlet />
      </RoleShell>
    </RequireRole>
  );
}

function LandlordManagedGuard() {
  return (
    <RequireActiveLandlordSubscription>
      <Outlet />
    </RequireActiveLandlordSubscription>
  );
}

function TenantLayout() {
  return (
    <RequireRole allowedRoles={['TENANT']}>
      <RoleShell role="TENANT">
        <Outlet />
      </RoleShell>
    </RequireRole>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootEntry />} />
      <Route
        path="/overview"
        element={
          <AppShell>
            <OverviewPage />
          </AppShell>
        }
      />
      <Route
        path="/status"
        element={
          <AppShell>
            <SystemStatusPage />
          </AppShell>
        }
      />
      <Route
        path="/login"
        element={
          <GuestOnlyRoute>
            <LoginPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnlyRoute>
            <RegisterLandlordPage />
          </GuestOnlyRoute>
        }
      />

      {/* Super Admin Portal */}
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminDashboardPage />} />
        <Route
          path="landlords"
          element={<AdminLandlordsPage key="landlords" mode="landlords" />}
        />
        <Route
          path="properties"
          element={<AdminMonitoringPage key="properties" resource="properties" />}
        />
        <Route
          path="tenants"
          element={<AdminMonitoringPage key="tenants" resource="tenants" />}
        />
        <Route
          path="subscriptions"
          element={<AdminLandlordsPage key="subscriptions" mode="subscriptions" />}
        />
        <Route path="transactions" element={<AdminTransactionsPage />} />
        <Route path="reports" element={<AdminReportsPage />} />
        <Route path="announcements" element={<AdminAnnouncementsPage />} />
        <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
      </Route>

      {/* Landlord Portal */}
      <Route path="/landlord" element={<LandlordLayout />}>
        {/* Subscription view remains accessible even if expired */}
        <Route
          path="subscription"
          element={
            <PortalPlaceholderPage
              title="Subscription & Trial"
              description="View your free trial status, billing period, and administrator activation instructions."
              upcomingPhase="Phase 05"
            />
          }
        />
        <Route element={<LandlordManagedGuard />}>
          <Route
            index
            element={
              <PortalPlaceholderPage
                title="Landlord Dashboard"
                description="Portfolio summary of properties, room occupancy, tenant payment statuses, collections, and outstanding balances."
                upcomingPhase="Phase 05–06"
              />
            }
          />
          <Route
            path="properties"
            element={
              <PortalPlaceholderPage
                title="Properties"
                description="Add and manage boarding house properties, contact details, and summaries."
                upcomingPhase="Phase 06"
              />
            }
          />
          <Route
            path="rooms"
            element={
              <PortalPlaceholderPage
                title="Rooms"
                description="Manage rooms, rates, capacity, maintenance status, and derived occupancy."
                upcomingPhase="Phase 06"
              />
            }
          />
          <Route
            path="tenants"
            element={
              <PortalPlaceholderPage
                title="Tenants"
                description="Create tenant records, assign rooms, and send one-time activation invitations."
                upcomingPhase="Phase 07"
              />
            }
          />
          <Route
            path="billing"
            element={
              <PortalPlaceholderPage
                title="Rent & Billing"
                description="Generate monthly rent bills with adjustments, due dates, and balance tracking."
                upcomingPhase="Phase 08"
              />
            }
          />
          <Route
            path="payments"
            element={
              <PortalPlaceholderPage
                title="Payments"
                description="Record payments atomically across bills with immutable reversal history."
                upcomingPhase="Phase 08"
              />
            }
          />
          <Route
            path="alerts"
            element={
              <PortalPlaceholderPage
                title="Rent Alerts"
                description="Monitor automated rent reminders and send manual one-way rent alerts."
                upcomingPhase="Phase 10"
              />
            }
          />
          <Route
            path="expenses"
            element={
              <PortalPlaceholderPage
                title="Expenses"
                description="Track operating expenses with optional private receipt attachments."
                upcomingPhase="Phase 11"
              />
            }
          />
          <Route
            path="reports"
            element={
              <PortalPlaceholderPage
                title="Reports & Analytics"
                description="Review rental collections, outstanding balances, room occupancy, and net income."
                upcomingPhase="Phase 11"
              />
            }
          />
          <Route
            path="settings"
            element={
              <PortalPlaceholderPage
                title="Landlord Settings"
                description="Manage business profile, contact information, and property timezone."
                upcomingPhase="Phase 05"
              />
            }
          />
        </Route>
      </Route>

      {/* Tenant Portal */}
      <Route path="/tenant" element={<TenantLayout />}>
        <Route
          index
          element={
            <PortalPlaceholderPage
              title="Tenant Home"
              description="Overview of your assigned boarding house, room, current rent bill, balance, and recent alerts."
              upcomingPhase="Phase 09"
            />
          }
        />
        <Route
          path="boarding-house"
          element={
            <PortalPlaceholderPage
              title="My Boarding House"
              description="View your assigned property, room details, monthly rent, and provided contact information."
              upcomingPhase="Phase 09"
            />
          }
        />
        <Route
          path="rent"
          element={
            <PortalPlaceholderPage
              title="My Rent"
              description="View current and historical monthly rent bills, due dates, and remaining balances."
              upcomingPhase="Phase 09"
            />
          }
        />
        <Route
          path="payments"
          element={
            <PortalPlaceholderPage
              title="Payment History"
              description="Review your official payment records and bill allocations."
              upcomingPhase="Phase 09"
            />
          }
        />
        <Route
          path="notifications"
          element={
            <PortalPlaceholderPage
              title="Notifications"
              description="View upcoming, due-today, overdue, and manual landlord rent alerts."
              upcomingPhase="Phase 10"
            />
          }
        />
        <Route
          path="profile"
          element={
            <PortalPlaceholderPage
              title="My Profile"
              description="View personal rental details, update permitted contact details, and change your password."
              upcomingPhase="Phase 09"
            />
          }
        />
      </Route>

      <Route
        path="*"
        element={
          <AppShell>
            <NotFoundPage />
          </AppShell>
        }
      />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
