import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider } from './context/AppContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { BudgetBitePage } from './pages/BudgetBitePage';
import { CrowdCravePage } from './pages/CrowdCravePage';
import { CampusPodsPage } from './pages/CampusPodsPage';
import { CampusFeastPage } from './pages/CampusFeastPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProfilePage } from './pages/ProfilePage';
import { PartnerDashboardPage } from './pages/PartnerDashboardPage';
import { DeliveryDashboardPage } from './pages/DeliveryDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/budgetbite" element={<BudgetBitePage />} />
              <Route path="/crowdcrave" element={<CrowdCravePage />} />
              <Route path="/campuspods" element={<CampusPodsPage />} />
              <Route path="/campusfeast" element={<CampusFeastPage />} />
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/partner" element={<PartnerDashboardPage />} />
              <Route path="/delivery" element={<DeliveryDashboardPage />} />
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        </AppProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
