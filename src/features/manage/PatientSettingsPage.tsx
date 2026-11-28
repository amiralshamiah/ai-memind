import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { useCircle } from '@/features/circles/circleContext'
import { PageHeader, Section } from './PageHeader'

/** Wait time between hints (5–20 s, default 8) and reading aloud (§7.3). Subject and family. */
export function PatientSettingsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const [wait, setWait] = useState(8)
  const [readAloud, setReadAloud] = useState(true)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void supabase
      .from('patient_settings')
      .select('hint_wait_seconds, read_aloud')
      .eq('circle_id', circle.circle_id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setWait(data.hint_wait_seconds)
          setReadAloud(data.read_aloud)
        }
      })
  }, [circle.circle_id])

  async function save(next: { hint_wait_seconds: number; read_aloud: boolean }) {
    setSaved(false)
    const { error } = await supabase.from('patient_settings').upsert({ circle_id: circle.circle_id, ...next })
    if (!error) setSaved(true)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('patientSettings.title')} backTo={backTo} />
      <Section>
        <Label htmlFor="wait">{t('patientSettings.wait', { seconds: wait })}</Label>
        <input
          id="wait"
          type="range"
          min={5}
          max={20}
          step={1}
          value={wait}
          onChange={(e) => setWait(Number(e.target.value))}
          onPointerUp={() => void save({ hint_wait_seconds: wait, read_aloud: readAloud })}
          onKeyUp={() => void save({ hint_wait_seconds: wait, read_aloud: readAloud })}
          className="h-11 w-full accent-[var(--primary)]"
        />
        <p className="text-sm text-muted-foreground">{t('patientSettings.waitHint')}</p>
        <label className="flex min-h-12 items-center gap-3 font-bold">
          <input
            id="read-aloud"
            type="checkbox"
            checked={readAloud}
            onChange={(e) => {
              setReadAloud(e.target.checked)
              void save({ hint_wait_seconds: wait, read_aloud: e.target.checked })
            }}
            className="size-6 accent-[var(--primary)]"
          />
          {t('patientSettings.readAloud')}
        </label>
        {saved && <p className="font-bold text-primary" role="status">{t('patientSettings.saved')}</p>}
      </Section>
    </div>
  )
}
