import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { DataProvider } from '@/contexts/DataContext'
import { AdminShell } from '@/components/AdminShell'
import { CareersPage } from '@/pages/CareersPage'
import { JobDetailPage } from '@/pages/JobDetailPage'
import { PublicApplyPage } from '@/pages/PublicApplyPage'
import { AdminLoginPage } from '@/pages/AdminLoginPage'
import { AdminDashboardPage } from '@/pages/AdminDashboardPage'
import { AdminBoardPage } from '@/pages/AdminBoardPage'
import { AdminVagaPage } from '@/pages/AdminVagaPage'
import { AdminVagasListPage, AdminCandidatesPage } from '@/pages/AdminListsPage'
import { AdminUnitsPage } from '@/pages/AdminUnitsPage'
import { AdminSelectionPage } from '@/pages/AdminSelectionPage'
import { RhAccessPage } from '@/pages/RhAccessPage'
import { OwnerDashboardPage } from '@/pages/OwnerDashboardPage'
import { ManagersPage } from '@/pages/ManagersPage'
import { UnitLayout } from '@/pages/unit/UnitLayout'
import { UnitOverviewTab } from '@/pages/unit/UnitOverviewTab'
import { UnitCollaboratorsTab } from '@/pages/unit/UnitCollaboratorsTab'
import { UnitScheduleTab } from '@/pages/unit/UnitScheduleTab'
import { GestaoStoreProvider } from '@/features/gestao/GestaoStoreProvider'
import { canonicalTvPath, TvCompetitionPage } from '@/pages/TvCompetitionPage'
import { PeopleOpsPage } from '@/pages/PeopleOpsPage'
import { CollaboratorsPage } from '@/pages/CollaboratorsPage'
import { CollaboratorPortalPage } from '@/pages/CollaboratorPortalPage'
import { TimeReportsPage } from '@/pages/TimeReportsPage'
import { TimeOffPage } from '@/pages/TimeOffPage'
import { MonthlyRhReportPage } from '@/pages/MonthlyRhReportPage'
import { FinanceBridgePage } from '@/pages/FinanceBridgePage'
import { ManagerHomePage } from '@/pages/ManagerHomePage'
import { CollaboratorHomePage } from '@/pages/CollaboratorHomePage'
import { MaintenancePage } from '@/pages/MaintenancePage'

function UnknownRoute() {
  const { pathname, search, hash } = useLocation()
  const canonical = canonicalTvPath(pathname)
  if (canonical && canonical !== pathname) return <Navigate to={`${canonical}${search}${hash}`} replace />
  return <Navigate to="/" replace />
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/tv/competicao" element={<TvCompetitionPage />} />
          <Route path="/tv/competicao/:unit" element={<TvCompetitionPage />} />
          <Route path="/tv/:unit" element={<TvCompetitionPage />} />
          <Route path="/dirceu" element={<TvCompetitionPage />} />
          <Route path="/promorar" element={<TvCompetitionPage />} />
          <Route path="/mocambinho" element={<TvCompetitionPage />} />
          <Route path="/colaborador/:token" element={<CollaboratorPortalPage />} />

          {/* Legado candidato → site público */}
          <Route path="/auth" element={<Navigate to="/" replace />} />
          <Route path="/candidato" element={<Navigate to="/" replace />} />
          <Route path="/perfil" element={<Navigate to="/" replace />} />
          <Route path="/mensagens" element={<Navigate to="/" replace />} />

          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route element={<DataProvider><GestaoStoreProvider><Outlet /></GestaoStoreProvider></DataProvider>}>
            <Route path="/" element={<CareersPage />} />
            <Route path="/vagas/:id" element={<JobDetailPage />} />
            <Route path="/vagas/:id/candidatar" element={<PublicApplyPage />} />
            <Route path="/admin" element={<AdminShell />}>
              <Route index element={<OwnerDashboardPage />} />
              <Route path="visao-geral" element={<OwnerDashboardPage />} />
              <Route path="unidade/:unitId" element={<UnitLayout />}>
                <Route index element={<UnitOverviewTab />} />
                <Route path="colaboradores" element={<UnitCollaboratorsTab />} />
                <Route path="escala" element={<UnitScheduleTab />} />
              </Route>
              <Route path="ponto" element={<TimeReportsPage />} />
              <Route path="folgas" element={<TimeOffPage />} />
              <Route path="relatorios-rh" element={<MonthlyRhReportPage />} />
              <Route path="financeiro" element={<FinanceBridgePage />} />
              <Route path="gerentes" element={<ManagersPage />} />
              <Route path="minha-unidade" element={<ManagerHomePage />} />
              <Route path="manutencoes" element={<MaintenancePage />} />
              <Route path="eu" element={<CollaboratorHomePage />} />
              <Route path="rh" element={<AdminDashboardPage />} />
              <Route path="pessoas" element={<PeopleOpsPage />} />
              <Route path="colaboradores" element={<CollaboratorsPage />} />
              <Route path="quadro" element={<AdminBoardPage />} />
              <Route path="unidades" element={<AdminUnitsPage />} />
              <Route path="vagas" element={<AdminVagasListPage />} />
              <Route path="vagas/:id" element={<AdminVagaPage />} />
              <Route path="candidatos" element={<AdminCandidatesPage />} />
              <Route path="selecao" element={<AdminSelectionPage />} />
              <Route path="acesso" element={<RhAccessPage />} />
              <Route path="mensagens" element={<Navigate to="/admin/selecao" replace />} />
            </Route>

          </Route>
          <Route path="*" element={<UnknownRoute />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
