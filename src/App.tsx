import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { LoginPage } from '@/features/auth/LoginPage'
import { AuthCallbackPage } from '@/features/auth/AuthCallbackPage'
import { HomePage } from '@/features/circles/HomePage'
import { AreaGate } from '@/features/circles/AreaGate'
import { NotFoundPage } from '@/features/shell/NoAccessPage'
import { FullPageLoading } from '@/features/shell/FullPageState'

// Each area is its own chunk, so the patient device does not download the family or doctor area.
const area = <T extends Record<string, React.ComponentType>>(load: () => Promise<T>, name: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[name] as React.ComponentType })))

const subject = () => import('@/features/subject/SubjectArea')
const family = () => import('@/features/family/FamilyArea')
const doctor = () => import('@/features/doctor/DoctorArea')
const patient = () => import('@/features/patient/PatientMode')

const SubjectLayout = area(subject, 'SubjectLayout')
const SubjectOverview = area(subject, 'SubjectOverview')
const SubjectMemories = area(subject, 'SubjectMemories')
const SubjectPeople = area(subject, 'SubjectPeople')
const SubjectConsents = area(subject, 'SubjectConsents')
const SubjectSettings = area(subject, 'SubjectSettings')
const FamilyLayout = area(family, 'FamilyLayout')
const FamilyOverview = area(family, 'FamilyOverview')
const FamilyMemories = area(family, 'FamilyMemories')
const FamilyAppointments = area(family, 'FamilyAppointments')
const FamilyMedications = area(family, 'FamilyMedications')
const DoctorLayout = area(doctor, 'DoctorLayout')
const DoctorReports = area(doctor, 'DoctorReports')
const DoctorNotes = area(doctor, 'DoctorNotes')
const PatientLayout = area(patient, 'PatientLayout')
const PatientToday = area(patient, 'PatientToday')
const PatientRemember = area(patient, 'PatientRemember')
const PatientEvening = area(patient, 'PatientEvening')

export function App() {
  return (
    <Suspense fallback={<FullPageLoading />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />

      <Route element={<RequireAuth />}>
        <Route index element={<HomePage />} />

        <Route path="c/:circleId/me" element={<AreaGate area="subject" />}>
          <Route element={<SubjectLayout />}>
            <Route index element={<SubjectOverview />} />
            <Route path="memories" element={<SubjectMemories />} />
            <Route path="people" element={<SubjectPeople />} />
            <Route path="consents" element={<SubjectConsents />} />
            <Route path="settings" element={<SubjectSettings />} />
          </Route>
        </Route>

        <Route path="c/:circleId/patient" element={<AreaGate area="patient" />}>
          <Route element={<PatientLayout />}>
            <Route index element={<PatientToday />} />
            <Route path="remember" element={<PatientRemember />} />
            <Route path="evening" element={<PatientEvening />} />
          </Route>
        </Route>

        <Route path="c/:circleId/family" element={<AreaGate area="family" />}>
          <Route element={<FamilyLayout />}>
            <Route index element={<FamilyOverview />} />
            <Route path="memories" element={<FamilyMemories />} />
            <Route path="appointments" element={<FamilyAppointments />} />
            <Route path="medications" element={<FamilyMedications />} />
          </Route>
        </Route>

        <Route path="c/:circleId/doctor" element={<AreaGate area="doctor" />}>
          <Route element={<DoctorLayout />}>
            <Route index element={<DoctorReports />} />
            <Route path="notes" element={<DoctorNotes />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  )
}
