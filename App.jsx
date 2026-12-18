import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { TelemetryProvider } from './context/TelemetryContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';

import AlertsPage from './pages/AlertsPage';
import AnomaliesPage from './pages/AnomaliesPage';
import AssistantPage from './pages/AssistantPage';
import DashboardPage from './pages/DashboardPage';
import DigitalTwinPage from './pages/DigitalTwinPage';
import EnergyAnalyticsPage from './pages/EnergyAnalyticsPage';
import FactoriesPage from './pages/FactoriesPage';
import LiveIoTPage from './pages/LiveIoTPage';
import LoginPage from './pages/LoginPage';
import MachineDetailsPage from './pages/MachineDetailsPage';
import MachinesPage from './pages/MachinesPage';
import MaintenancePage from './pages/MaintenancePage';
import PowerBIPage from './pages/PowerBIPage';
import PredictiveMLPage from './pages/PredictiveMLPage';
import ProductionAnalyticsPage from './pages/ProductionAnalyticsPage';
import ProfilePage from './pages/ProfilePage';
import RegisterPage from './pages/RegisterPage';
import SensorsPage from './pages/SensorsPage';
import SettingsPage from './pages/SettingsPage';
import UsersAdminPage from './pages/UsersAdminPage';
import WorkOrdersPage from './pages/WorkOrdersPage';

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <TelemetryProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route
                  element={
                    <ProtectedRoute>
                      <Layout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<DashboardPage />} />
                  <Route path="/factories" element={<FactoriesPage />} />
                  <Route path="/machines" element={<MachinesPage />} />
                  <Route path="/machines/:id" element={<MachineDetailsPage />} />
                  <Route path="/iot/live" element={<LiveIoTPage />} />
                  <Route path="/sensors" element={<SensorsPage />} />
                  <Route path="/ml/predictive" element={<PredictiveMLPage />} />
                  <Route path="/ml/anomalies" element={<AnomaliesPage />} />
                  <Route path="/digital-twin" element={<DigitalTwinPage />} />
                  <Route path="/maintenance" element={<MaintenancePage />} />
                  <Route path="/work-orders" element={<WorkOrdersPage />} />
                  <Route path="/analytics/energy" element={<EnergyAnalyticsPage />} />
                  <Route path="/analytics/production" element={<ProductionAnalyticsPage />} />
                  <Route path="/alerts" element={<AlertsPage />} />
                  <Route path="/assistant" element={<AssistantPage />} />
                  <Route path="/reports/powerbi" element={<PowerBIPage />} />
                  <Route
                    path="/admin/users"
                    element={
                      <ProtectedRoute roles={['Super Admin']}>
                        <UsersAdminPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </TelemetryProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
