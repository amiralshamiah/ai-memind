import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { LoginPage } from '@/features/auth/LoginPage'
import { AuthCallbackPage } from '@/features/auth/AuthCallbackPage'
import { HomePage } from '@/features/circles/HomePage'
import { AreaGate } from '@/features/circles/AreaGate'
import { NotFoundPage } from '@/features/shell/NoAccessPage'
import { FullPageLoading } from '@/features/shell/FullPageState'
import { PatientLockGuard } from '@/features/patient/PatientLockGuard'
import { useCircle } from '@/features/circles/circleContext'

// Each area is its own chunk, so the patient device does not download the family or doctor area.
const area = <T extends Record<string, React.ComponentType<never>>>(load: () => Promise<T>, name: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[name] as React.ComponentType })))

const subject = () => import('@/features/subject/SubjectArea')
const family = () => import('@/features/family/FamilyArea')
const doctor = () => import('@/features/doctor/DoctorArea')
const patient = () => import('@/features/patient/PatientMode')
const manage = () => import('@/features/manage')

const SubjectLayout = area(subject, 'SubjectLayout')
const SubjectOverview = area(subject, 'SubjectOverview')
const SubjectInterview = area(subject, 'SubjectInterview')
const FamilyLayout = area(family, 'FamilyLayout')
const FamilyOverview = area(family, 'FamilyOverview')
const FamilyAppointments = area(family, 'FamilyAppointments')
const FamilyMedications = area(family, 'FamilyMedications')
const DoctorLayout = area(doctor, 'DoctorLayout')
const DoctorReports = area(doctor, 'DoctorReports')
const DoctorNotes = area(doctor, 'DoctorNotes')
const DoctorReport = area(doctor, 'DoctorReport')
const PatientLayout = area(patient, 'PatientLayout')
const PatientToday = area(patient, 'PatientToday')
const PatientRemember = area(patient, 'PatientRemember')
const PatientEvening = area(patient, 'PatientEvening')
const PatientPersonCard = area(patient, 'PatientPersonCard')
const ConsentsPage = lazy(() => manage().then((m) => ({ default: m.ConsentsPage })))
const MembersPage = lazy(() => manage().then((m) => ({ default: m.MembersPage })))
const GuardianPage = lazy(() => manage().then((m) => ({ default: m.GuardianPage })))
const TopicsPage = lazy(() => manage().then((m) => ({ default: m.TopicsPage })))
const AuditPage = lazy(() => manage().then((m) => ({ default: m.AuditPage })))
const DataPage = lazy(() => manage().then((m) => ({ default: m.DataPage })))
const PinPage = lazy(() => manage().then((m) => ({ default: m.PinPage })))
const CirclePage = lazy(() => manage().then((m) => ({ default: m.CirclePage })))
const HubPage = lazy(() => manage().then((m) => ({ default: m.HubPage })))
const PatientSettingsPage = lazy(() => manage().then((m) => ({ default: m.PatientSettingsPage })))
const AppointmentsPage = lazy(() => manage().then((m) => ({ default: m.AppointmentsPage })))
const MedicationsPage = lazy(() => manage().then((m) => ({ default: m.MedicationsPage })))
const NotificationsPage = lazy(() => manage().then((m) => ({ default: m.NotificationsPage })))
const ConstitutionPage = lazy(() => manage().then((m) => ({ default: m.ConstitutionPage })))
const VoicePage = lazy(() => manage().then((m) => ({ default: m.VoicePage })))
const TwinPage = lazy(() => manage().then((m) => ({ default: m.TwinPage })))
const ReportsPage = lazy(() => manage().then((m) => ({ default: m.ReportsPage })))
const ReportPage = lazy(() => manage().then((m) => ({ default: m.ReportPage })))
const LegacyPage = lazy(() => manage().then((m) => ({ default: m.LegacyPage })))
const MessagesPage = lazy(() => manage().then((m) => ({ default: m.MessagesPage })))
const ProtocolPage = lazy(() => manage().then((m) => ({ default: m.ProtocolPage })))
const PeoplePage = lazy(() => manage().then((m) => ({ default: m.PeoplePage })))
const LibraryPage = lazy(() => manage().then((m) => ({ default: m.LibraryPage })))
const MemoryPage = lazy(() => manage().then((m) => ({ default: m.MemoryPage })))
const PersonPage = lazy(() => manage().then((m) => ({ default: m.PersonPage })))
const PersonConsentPage = lazy(() => import('@/features/people/PersonConsentPage').then((m) => ({ default: m.PersonConsentPage })))
const CreateCirclePage = lazy(() => import('@/features/onboarding/CreateCirclePage').then((m) => ({ default: m.CreateCirclePage })))
const InvitePage = lazy(() => import('@/features/invites/InvitePage').then((m) => ({ default: m.InvitePage })))
const PrivacyPage = lazy(() => import('@/features/privacy/PrivacyPage').then((m) => ({ default: m.PrivacyPage })))

type HubSegment = 'me' | 'family' | 'doctor'

function Hub({ segment, hub }: { segment: HubSegment; hub: string }) {
  const c = useCircle()
  return <HubPage base={`/c/${c.circle_id}/${segment}/${hub}`} />
}

function People({ segment, sub, backTo, detail }: { segment: HubSegment; sub: string; backTo?: boolean; detail?: boolean }) {
  const c = useCircle()
  const base = `/c/${c.circle_id}/${segment}/${sub}`
  if (detail) return <PersonPage base={base} />
  return <PeoplePage base={base} backTo={backTo ? base.replace(/\/people$/, '') : undefined} />
}

function Library({ segment, detail }: { segment: 'me' | 'family'; detail?: boolean }) {
  const c = useCircle()
  const base = `/c/${c.circle_id}/${segment}/memories`
  return detail ? <MemoryPage base={base} /> : <LibraryPage base={base} />
}

function Back({ segment, hub, page: Page }: { segment: HubSegment; hub: string; page: React.ComponentType<{ backTo?: string }> }) {
  const c = useCircle()
  return <Page backTo={`/c/${c.circle_id}/${segment}/${hub}`} />
}

function HubReports({ segment, hub }: { segment: HubSegment; hub: string }) {
  const c = useCircle()
  const base = `/c/${c.circle_id}/${segment}/${hub}`
  return <ReportsPage base={`${base}/reports`} backTo={base} />
}

function HubReport({ segment, hub }: { segment: HubSegment; hub: string }) {
  const c = useCircle()
  return <ReportPage backTo={`/c/${c.circle_id}/${segment}/${hub}/reports`} />
}

/** Shared pages (consents, members, …) under a hub: /me/settings, /family/more, /doctor/more. */
function hubRoutes(segment: HubSegment, hub: string, opts: { consents: boolean }) {
  const page = (Page: React.ComponentType<{ backTo?: string }>) => <Back segment={segment} hub={hub} page={Page} />
  return (
    <Route path={hub}>
      <Route index element={<Hub segment={segment} hub={hub} />} />
      {opts.consents && <Route path="consents" element={page(ConsentsPage)} />}
      <Route path="circle" element={page(CirclePage)} />
      <Route path="members" element={page(MembersPage)} />
      <Route path="guardian" element={page(GuardianPage)} />
      <Route path="pin" element={page(PinPage)} />
      <Route path="topics" element={page(TopicsPage)} />
      <Route path="audit" element={page(AuditPage)} />
      <Route path="data" element={page(DataPage)} />
      {segment !== 'doctor' && <Route path="patient" element={page(PatientSettingsPage)} />}
      {segment !== 'doctor' && <Route path="notifications" element={page(NotificationsPage)} />}
      {segment === 'family' && <Route path="constitution" element={page(ConstitutionPage)} />}
      {segment !== 'doctor' && <Route path="voice" element={page(VoicePage)} />}
      {segment === 'me' && <Route path="twin" element={page(TwinPage)} />}
      {segment === 'me' && <Route path="protocol" element={page(ProtocolPage)} />}
      {segment !== 'doctor' && <Route path="legacy" element={page(LegacyPage)} />}
      {segment === 'family' && <Route path="messages" element={page(MessagesPage)} />}
      {segment !== 'doctor' && (
        <Route path="reports">
          <Route index element={<HubReports segment={segment} hub={hub} />} />
          <Route path=":reportId" element={<HubReport segment={segment} hub={hub} />} />
        </Route>
      )}
      {segment === 'me' && <Route path="appointments" element={page(AppointmentsPage)} />}
      {segment === 'me' && <Route path="medications" element={page(MedicationsPage)} />}
      {segment === 'family' && (
        <Route path="people">
          <Route index element={<People segment={segment} sub={`${hub}/people`} backTo />} />
          <Route path="new" element={<People segment={segment} sub={`${hub}/people`} detail />} />
          <Route path=":personId" element={<People segment={segment} sub={`${hub}/people`} detail />} />
        </Route>
      )}
    </Route>
  )
}

function SubjectConsents() {
  return <ConsentsPage />
}

export function App() {
  return (
    <Suspense fallback={<FullPageLoading />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/datenschutz" element={<PrivacyPage />} />
        <Route path="/einladung/:token" element={<InvitePage />} />
        <Route path="/zustimmung/:token" element={<PersonConsentPage />} />

        <Route element={<RequireAuth />}>
          <Route path="c/:circleId/patient" element={<AreaGate area="patient" />}>
            <Route element={<PatientLayout />}>
              <Route index element={<PatientToday />} />
              <Route path="remember" element={<PatientRemember />} />
              <Route path="evening" element={<PatientEvening />} />
              <Route path="person/:personId" element={<PatientPersonCard />} />
            </Route>
          </Route>

          <Route element={<PatientLockGuard />}>
            <Route index element={<HomePage />} />
            <Route path="neu" element={<CreateCirclePage />} />

            <Route path="c/:circleId/me" element={<AreaGate area="subject" />}>
              <Route element={<SubjectLayout />}>
                <Route index element={<SubjectOverview />} />
                <Route path="memories">
                  <Route index element={<Library segment="me" />} />
                  <Route path="new" element={<Library segment="me" detail />} />
                  <Route path=":memoryId" element={<Library segment="me" detail />} />
                </Route>
                <Route path="interview" element={<SubjectInterview />} />
                <Route path="people">
                  <Route index element={<People segment="me" sub="people" />} />
                  <Route path="new" element={<People segment="me" sub="people" detail />} />
                  <Route path=":personId" element={<People segment="me" sub="people" detail />} />
                </Route>
                <Route path="consents" element={<SubjectConsents />} />
                <Route path="constitution" element={<ConstitutionPage />} />
                {hubRoutes('me', 'settings', { consents: false })}
              </Route>
            </Route>

            <Route path="c/:circleId/family" element={<AreaGate area="family" />}>
              <Route element={<FamilyLayout />}>
                <Route index element={<FamilyOverview />} />
                <Route path="memories">
                  <Route index element={<Library segment="family" />} />
                  <Route path="new" element={<Library segment="family" detail />} />
                  <Route path=":memoryId" element={<Library segment="family" detail />} />
                </Route>
                <Route path="appointments" element={<FamilyAppointments />} />
                <Route path="medications" element={<FamilyMedications />} />
                <Route path="twin" element={<TwinPage />} />
                <Route path="protocol" element={<ProtocolPage />} />
                {hubRoutes('family', 'more', { consents: true })}
              </Route>
            </Route>

            <Route path="c/:circleId/doctor" element={<AreaGate area="doctor" />}>
              <Route element={<DoctorLayout />}>
                <Route index element={<DoctorReports />} />
                <Route path="reports/:reportId" element={<DoctorReport />} />
                <Route path="notes" element={<DoctorNotes />} />
                {hubRoutes('doctor', 'more', { consents: false })}
              </Route>
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}

