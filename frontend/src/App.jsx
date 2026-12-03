import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider, CssBaseline, Box, CircularProgress } from '@mui/material';
import theme from './theme';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/AppLayout';
import PageErrorBoundary from './components/PageErrorBoundary';

import Login from './pages/Login';

// Every page after login is its own chunk, so the first screen (Login) only downloads and parses the
// code it needs. PDF/Excel libraries end up in the Payroll / Site Analytics chunks.
const pageLoaders = {
  Dashboard: () => import('./pages/Dashboard'),
  Attendance: () => import('./pages/Attendance'),
  Workers: () => import('./pages/Workers'),
  WorkerDetail: () => import('./pages/WorkerDetail'),
  Sites: () => import('./pages/Sites'),
  Advances: () => import('./pages/Advances'),
  Payroll: () => import('./pages/Payroll'),
  SiteAnalytics: () => import('./pages/SiteAnalytics'),
  Materials: () => import('./pages/Materials'),
  MaterialVendorDetail: () => import('./pages/MaterialVendorDetail'),
  MaterialPurchaseDetail: () => import('./pages/MaterialPurchaseDetail'),
  MaterialReport: () => import('./pages/MaterialReport'),
};

// Lazy components are created once per page and reused, so navigating between pages never flashes the
// loading spinner. "Try again" after a failed download replaces the page's component (React.lazy keeps a
// failed import forever), so the next render re-imports it.
const lazyPages = {};
const getLazyPage = (name) => {
  if (!lazyPages[name]) lazyPages[name] = lazy(pageLoaders[name]);
  return lazyPages[name];
};
const resetLazyPage = (name) => {
  lazyPages[name] = lazy(pageLoaders[name]);
};

// Runs `task` when the browser is idle (Safari / iOS have no requestIdleCallback). Returns a cancel function.
const whenIdle = (task) => {
  if ('requestIdleCallback' in window) {
    const handle = window.requestIdleCallback(task, { timeout: 4000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, 1500);
  return () => window.clearTimeout(handle);
};

// Once the first screen is up and the browser is idle, fetch the remaining page chunks in the background
// so later navigation never waits for the network. Light pages first; Payroll and Site Analytics pull in
// the PDF/Excel libraries, so they follow in a separate idle slot. Failures are ignored (the page then
// simply loads on demand).
const prefetchPages = () => {
  const { Payroll: loadPayroll, SiteAnalytics: loadSiteAnalytics, Materials: _materials,
    MaterialVendorDetail: _vendor, MaterialPurchaseDetail: _purchase, MaterialReport: _report, ...light } = pageLoaders;
  Promise.allSettled(Object.values(light).map((load) => load())).then(() => {
    whenIdle(() => [loadPayroll, loadSiteAnalytics].forEach((load) => load().catch(() => {})));
  });
};

const PageLoader = () => (
  <Box sx={{ py: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <CircularProgress size={28} />
  </Box>
);

// The error boundary and Suspense sit inside the layout, so the navigation shell stays on screen while a
// page loads or if it fails; a failed page shows "Try again" / "Reload app" instead of a blank screen.
const PageSlot = ({ name }) => {
  const [attempt, setAttempt] = useState(0);
  // getLazyPage returns the same cached component on every render; it only changes after a retry,
  // where remounting the page is exactly the intent.
  const Page = getLazyPage(name);
  const retry = () => {
    resetLazyPage(name);
    setAttempt((n) => n + 1);
  };
  return (
    <PageErrorBoundary key={attempt} onRetry={retry} retriedByUser={attempt > 0}>
      <Suspense fallback={<PageLoader />}>
        {/* oxlint-disable-next-line react/static-components -- cached component, see above */}
        <Page />
      </Suspense>
    </PageErrorBoundary>
  );
};

const ProtectedRoute = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

function App() {
  useEffect(() => whenIdle(prefetchPages), []);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Login Route */}
            <Route path="/login" element={<Login />} />

            {/* Protected Single-Admin Routes */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<PageSlot name="Dashboard" />} />
              <Route path="attendance" element={<PageSlot name="Attendance" />} />
              <Route path="workers" element={<PageSlot name="Workers" />} />
              <Route path="workers/:id" element={<PageSlot name="WorkerDetail" />} />
              <Route path="sites" element={<PageSlot name="Sites" />} />
              <Route path="advances" element={<PageSlot name="Advances" />} />
              <Route path="payroll" element={<PageSlot name="Payroll" />} />
              <Route path="analytics" element={<PageSlot name="SiteAnalytics" />} />
              <Route path="materials" element={<PageSlot name="Materials" />} />
              <Route path="materials/vendors/:id" element={<PageSlot name="MaterialVendorDetail" />} />
              <Route path="materials/purchases/:id" element={<PageSlot name="MaterialPurchaseDetail" />} />
              <Route path="materials/report" element={<PageSlot name="MaterialReport" />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
