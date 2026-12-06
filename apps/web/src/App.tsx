import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import type { Role } from './types';
import { DemoProvider, useDemo } from './store/DemoContext';
import { AppShell } from './components/AppShell';
import { LoginPage } from './pages/Login';
import { DriverHome } from './pages/driver/DriverHome';
import { NewInspection } from './pages/driver/NewInspection';
import { DriverInspections } from './pages/driver/DriverInspections';
import { DriverMessageDetail, DriverMessages } from './pages/driver/Messages';
import { MechanicDashboard } from './pages/mechanic/MechanicDashboard';
import { MechanicInspections } from './pages/mechanic/MechanicInspections';
import { DvirDetail } from './pages/mechanic/DvirDetail';
import { WorkOrders } from './pages/mechanic/WorkOrders';
import { WorkOrderDetail } from './pages/mechanic/WorkOrderDetail';
import { ManagerDashboard } from './pages/manager/ManagerDashboard';
import { TrainingDetail, TrainingPage } from './pages/shared/Training';
import { UpdateDetail, UpdatesPage } from './pages/shared/Updates';
import { TruckHistoryPage } from './pages/shared/TruckHistory';
import { MorePage } from './pages/shared/More';
import { ChangelogPage } from './pages/shared/Changelog';

function RequireRole({ role }: { role: Role }) {
  const { state } = useDemo();
  if (state.session?.role !== role) return <Navigate to="/" replace />;
  return (
    <AppShell role={role}>
      <Outlet />
    </AppShell>
  );
}

export default function App() {
  return (
    <DemoProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<LoginPage />} />

          <Route element={<RequireRole role="driver" />}>
            <Route path="/driver" element={<DriverHome />} />
            <Route path="/driver/inspect" element={<NewInspection />} />
            <Route path="/driver/inspections" element={<DriverInspections />} />
            <Route path="/driver/training" element={<TrainingPage role="driver" />} />
            <Route path="/driver/training/:id" element={<TrainingDetail role="driver" />} />
            <Route path="/driver/messages" element={<DriverMessages />} />
            <Route path="/driver/messages/:id" element={<DriverMessageDetail />} />
            <Route path="/driver/more" element={<MorePage role="driver" />} />
            <Route path="/driver/changelog" element={<ChangelogPage role="driver" />} />
            <Route path="/driver/updates" element={<UpdatesPage role="driver" />} />
            <Route path="/driver/updates/:id" element={<UpdateDetail role="driver" />} />
            <Route path="/driver/truck/:id" element={<TruckHistoryPage role="driver" />} />
          </Route>

          <Route element={<RequireRole role="mechanic" />}>
            <Route path="/mechanic" element={<MechanicDashboard />} />
            <Route path="/mechanic/inspections" element={<MechanicInspections />} />
            <Route path="/mechanic/inspections/:id" element={<DvirDetail />} />
            <Route path="/mechanic/workorders" element={<WorkOrders />} />
            <Route path="/mechanic/workorders/:id" element={<WorkOrderDetail />} />
            <Route path="/mechanic/training" element={<TrainingPage role="mechanic" />} />
            <Route path="/mechanic/training/:id" element={<TrainingDetail role="mechanic" />} />
            <Route path="/mechanic/more" element={<MorePage role="mechanic" />} />
            <Route path="/mechanic/changelog" element={<ChangelogPage role="mechanic" />} />
            <Route path="/mechanic/updates" element={<UpdatesPage role="mechanic" />} />
            <Route path="/mechanic/updates/:id" element={<UpdateDetail role="mechanic" />} />
            <Route path="/mechanic/truck/:id" element={<TruckHistoryPage role="mechanic" />} />
          </Route>

          <Route element={<RequireRole role="manager" />}>
            <Route path="/manager" element={<ManagerDashboard />} />
            <Route path="/manager/more" element={<MorePage role="manager" />} />
            <Route path="/manager/changelog" element={<ChangelogPage role="manager" />} />
            <Route path="/manager/truck/:id" element={<TruckHistoryPage role="manager" />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </DemoProvider>
  );
}
