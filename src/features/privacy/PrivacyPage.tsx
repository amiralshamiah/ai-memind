import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/features/shell/Logo'
import { Section } from '@/features/manage/PageHeader'

interface Processor {
  name: string
  purpose: string
  region: string
  dpa: string
  consent: string
}

/** Public privacy page: intended purpose and processors (§9.1, §10). Mirrors docs/processors.md. */
export function PrivacyPage() {
  const { t } = useTranslation(['privacy', 'common', 'manage'])
  const processors = t('privacy:processors', { returnObjects: true }) as Processor[]
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <Link to="/" className="flex items-center gap-3 self-start">
        <Logo className="size-10" />
        <span className="text-2xl font-extrabold">{t('common:appName')}</span>
      </Link>
      <h1 className="text-4xl font-extrabold">{t('privacy:title')}</h1>
      <Section title={t('privacy:purposeTitle')}>
        <p className="text-lg">{t('common:intendedPurpose')}</p>
      </Section>
      <Section title={t('privacy:dataTitle')}>
        <p>{t('privacy:dataBody')}</p>
      </Section>
      <Section title={t('privacy:processorsTitle')}>
        <p className="text-muted-foreground">{t('privacy:processorsIntro')}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-left">
            <thead>
              <tr className="border-b">
                {(['colName', 'colPurpose', 'colRegion', 'colDpa', 'colConsent'] as const).map((c) => (
                  <th key={c} scope="col" className="py-2 pr-4 font-extrabold">{t(`privacy:${c}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {processors.map((p) => (
                <tr key={p.name} className="border-b align-top">
                  <th scope="row" className="py-2 pr-4 font-bold">{p.name}</th>
                  <td className="py-2 pr-4">{p.purpose}</td>
                  <td className="py-2 pr-4">{p.region}</td>
                  <td className="py-2 pr-4">{p.dpa}</td>
                  <td className="py-2 pr-4">{p.consent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title={t('privacy:rightsTitle')}>
        <p>{t('privacy:rightsBody')}</p>
      </Section>
      <Section title={t('privacy:guardianTitle')}>
        <p>{t('manage:guardian.legal')}</p>
      </Section>
    </main>
  )
}
