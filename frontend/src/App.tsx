import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { RequireAuth } from './components/layout/RequireAuth'
import { RoleGuard } from './components/layout/RoleGuard'
import { AuthProvider } from './contexts/AuthContext'
import { QueueProvider } from './contexts/QueueContext'
import { ShiftConfigProvider } from './contexts/ShiftConfigContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { ConfirmationProvider } from './contexts/ConfirmationContext'
import { ToastProvider } from './components/ui/Toast'
import { PreferencesProvider } from './contexts/PreferencesContext'
import { LoginPage } from './pages/auth/LoginPage'
import { AssyQueuePage } from './pages/production/AssyQueuePage'
import { CollectPlanPage } from './pages/production/CollectPlanPage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { AssyStorePage } from './pages/inventory/AssyStorePage'
import { ProductionBufferPage } from './pages/inventory/ProductionBufferPage'
import { StockBaselinePage } from './pages/inventory/StockBaselinePage'
import { StockLedgerPage } from './pages/inventory/StockLedgerPage'
import { StockOverviewPage } from './pages/inventory/StockOverviewPage'
import { SubAssyStorePage } from './pages/inventory/SubAssyStorePage'
import { SupplierQueuePage } from './pages/material/SupplierQueuePage'
import { BomPage } from './pages/master/BomPage'
import { CycleTimePage } from './pages/master/CycleTimePage'
import { KanbanConfigPage } from './pages/master/KanbanConfigPage'
import { LocationsPage } from './pages/master/LocationsPage'
import { MachinesPage } from './pages/master/MachinesPage'
import { ModelsPage } from './pages/master/ModelsPage'
import { PartsPage } from './pages/master/PartsPage'
import { ShiftsPage } from './pages/master/ShiftsPage'
import { StockPolicyPage } from './pages/master/StockPolicyPage'
import { WorkAreasPage } from './pages/master/WorkAreasPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ScannerSimulatorPage } from './pages/tools/ScannerSimulatorPage'
import { ProductionResultsPage } from './pages/production/ProductionResultsPage'
import { WeeklyPlanDetailPage } from './pages/production/WeeklyPlanDetailPage'
import { WeeklyPlanFormPage } from './pages/production/WeeklyPlanFormPage'
import { WeeklyPlanListPage } from './pages/production/WeeklyPlanListPage'

import { SubAssyQueuePage } from './pages/production/SubAssyQueuePage'
import { InventoryReportPage } from './pages/reports/InventoryReportPage'
import { MaterialUsagePage } from './pages/reports/MaterialUsagePage'
import { NgReportPage } from './pages/reports/NgReportPage'
import { ProductionReportPage } from './pages/reports/ProductionReportPage'
import { TransactionReportPage } from './pages/reports/TransactionReportPage'
import { BackupPage } from './pages/settings/BackupPage'
import { NotificationsPage } from './pages/settings/NotificationsPage'
import { PreferencesPage } from './pages/settings/PreferencesPage'
import { PrintingPage } from './pages/settings/PrintingPage'
import { ProductionCalendarPage } from './pages/settings/ProductionCalendarPage'
import { ProfilePage } from './pages/settings/ProfilePage'
import { DevicesPage } from './pages/users/DevicesPage'
import { RolesPermissionsPage } from './pages/users/RolesPermissionsPage'
import { UserListPage } from './pages/users/UserListPage'

export default function App() {
  return (
    <ThemeProvider>
      <PreferencesProvider>
        <ConfirmationProvider>
        <AuthProvider>
          <ShiftConfigProvider>
          <QueueProvider>
          <ToastProvider>
            <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/tools/scanner-simulator" element={<ScannerSimulatorPage />} />

              <Route
                element={
                  <RequireAuth>
                    <RoleGuard>
                      <AppShell />
                    </RoleGuard>
                  </RequireAuth>
                }
              >
                <Route path="/" element={<DashboardPage />} />

                <Route path="/production/assy-queue" element={<AssyQueuePage />} />
                <Route path="/production/queue" element={<SubAssyQueuePage />} />
                <Route path="/production/collect-plans" element={<CollectPlanPage />} />
                <Route path="/production/results" element={<ProductionResultsPage />} />
                <Route path="/production/weekly-plan" element={<WeeklyPlanListPage />} />
                <Route path="/production/weekly-plan/new" element={<WeeklyPlanFormPage />} />
                <Route path="/production/weekly-plan/create" element={<WeeklyPlanFormPage />} />
                <Route path="/production/weekly-plan/edit/:id" element={<WeeklyPlanFormPage />} />
                <Route path="/production/weekly-plan/:id" element={<WeeklyPlanDetailPage />} />

              <Route path="/material/supplier-queue" element={<SupplierQueuePage />} />

              <Route path="/inventory/overview" element={<StockOverviewPage />} />
              <Route path="/inventory/baseline" element={<StockBaselinePage />} />
              <Route path="/inventory/buffer" element={<ProductionBufferPage />} />
              <Route path="/inventory/assy-store" element={<AssyStorePage />} />
              <Route path="/inventory/sub-assy-store" element={<SubAssyStorePage />} />
              <Route path="/inventory/ledger" element={<StockLedgerPage />} />

              <Route path="/master/models" element={<ModelsPage />} />
              <Route path="/master/parts" element={<PartsPage />} />
              <Route path="/master/bom" element={<BomPage />} />
              <Route path="/master/cycle-time" element={<CycleTimePage />} />
              <Route path="/master/machines" element={<MachinesPage />} />
              <Route path="/master/stock-policy" element={<StockPolicyPage />} />
              <Route path="/master/locations" element={<LocationsPage />} />
              <Route path="/master/shifts" element={<ShiftsPage />} />
              <Route path="/master/kanban" element={<KanbanConfigPage />} />
              <Route path="/master/work-areas" element={<WorkAreasPage />} />

              <Route path="/reports/production" element={<ProductionReportPage />} />
              <Route path="/reports/inventory" element={<InventoryReportPage />} />
              <Route path="/reports/material-usage" element={<MaterialUsagePage />} />
              <Route path="/reports/ng" element={<NgReportPage />} />
              <Route path="/reports/transactions" element={<TransactionReportPage />} />

              <Route path="/users/list" element={<UserListPage />} />
              <Route path="/users/roles" element={<RolesPermissionsPage />} />
              <Route path="/users/devices" element={<DevicesPage />} />

              <Route path="/settings/profile" element={<ProfilePage />} />
              <Route path="/settings/preferences" element={<PreferencesPage />} />
              <Route path="/settings/production-calendar" element={<ProductionCalendarPage />} />
              <Route path="/settings/notifications" element={<NotificationsPage />} />
              <Route path="/settings/printing" element={<PrintingPage />} />
              <Route path="/settings/backup" element={<BackupPage />} />

              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
          </BrowserRouter>
          </ToastProvider>
          </QueueProvider>
          </ShiftConfigProvider>
        </AuthProvider>
        </ConfirmationProvider>
      </PreferencesProvider>
    </ThemeProvider>
  )
}
