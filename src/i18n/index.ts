import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import common from '@/locales/de/common.json'
import auth from '@/locales/de/auth.json'
import circles from '@/locales/de/circles.json'
import subject from '@/locales/de/subject.json'
import family from '@/locales/de/family.json'
import doctor from '@/locales/de/doctor.json'
import patient from '@/locales/de/patient.json'
import manage from '@/locales/de/manage.json'
import privacy from '@/locales/de/privacy.json'
import people from '@/locales/de/people.json'
import interview from '@/locales/de/interview.json'
import library from '@/locales/de/library.json'
import constitution from '@/locales/de/constitution.json'
import voice from '@/locales/de/voice.json'
import twin from '@/locales/de/twin.json'
import legacy from '@/locales/de/legacy.json'

export const resources = {
  de: { common, auth, circles, subject, family, doctor, patient, manage, privacy, people, interview, library, constitution, voice, twin, legacy },
} as const

export const namespaces = Object.keys(resources.de) as (keyof typeof resources.de)[]

void i18n.use(initReactI18next).init({
  resources,
  lng: 'de',
  fallbackLng: 'de',
  ns: namespaces,
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
})

export default i18n
