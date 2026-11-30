import { Glasses } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { canManage, useCircle, useCircleCtx } from '@/features/circles/circleContext'
import type { DiseaseStage } from '@/features/circles/types'
import { PageHeader, Section } from './PageHeader'

/** Wait time between hints (5–20 s, default 8) and reading aloud (§7.3). Subject and family. */
const withCurrent = (opts: number[], current: number) => (opts.includes(current) ? opts : [...opts, current].sort((a, b) => a - b))

export function PatientSettingsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const { reload } = useCircleCtx()
  const [stage, setStage] = useState<DiseaseStage>(circle.disease_stage ?? 'well')
  const [companion, setCompanion] = useState({ ambient_enabled: false, ambient_photo_seconds: 60, ambient_keep_days: 30, ambient_hesitation_seconds: 4 })
  const [wait, setWait] = useState(8)
  const [readAloud, setReadAloud] = useState(true)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void supabase
      .from('patient_settings')
      .select('hint_wait_seconds, read_aloud, ambient_enabled, ambient_photo_seconds, ambient_keep_days, ambient_hesitation_seconds')
      .eq('circle_id', circle.circle_id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setWait(data.hint_wait_seconds)
          setReadAloud(data.read_aloud)
          setCompanion({ ambient_enabled: data.ambient_enabled, ambient_photo_seconds: data.ambient_photo_seconds, ambient_keep_days: data.ambient_keep_days, ambient_hesitation_seconds: data.ambient_hesitation_seconds })
        }
      })
  }, [circle.circle_id])

  async function save(next: { hint_wait_seconds: number; read_aloud: boolean }) {
    setSaved(false)
    const { error } = await supabase.from('patient_settings').upsert({ circle_id: circle.circle_id, ...next })
    if (!error) setSaved(true)
  }

  async function saveCompanion(next: typeof companion) {
    setCompanion(next)
    setSaved(false)
    const { error } = await supabase.from('patient_settings').upsert({ circle_id: circle.circle_id, ...next })
    if (!error) setSaved(true)
  }

  async function saveStage(next: DiseaseStage) {
    setStage(next)
    setSaved(false)
    const { error } = await supabase.from('circles').update({ disease_stage: next }).eq('id', circle.circle_id)
    if (!error) {
      setSaved(true)
      await reload()
    }
  }

  const mayChangeView = canManage(circle) && !circle.locked
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('patientSettings.title')} backTo={backTo} />
      <Section title={t('patientSettings.companionTitle')}>
        <p className="text-sm text-muted-foreground">{t('patientSettings.companionBody')}</p>
        <label className="flex min-h-12 items-center gap-3 font-bold">
          <input type="checkbox" checked={companion.ambient_enabled} onChange={(e) => void saveCompanion({ ...companion, ambient_enabled: e.target.checked })} className="size-6 accent-[var(--primary)]" data-testid="companion-enabled" />
          {t('patientSettings.companionOn')}
        </label>
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-bold">{t('patientSettings.companionPhoto')}</span>
            <select value={companion.ambient_photo_seconds} onChange={(e) => void saveCompanion({ ...companion, ambient_photo_seconds: Number(e.target.value) })} className="min-h-11 rounded-md border bg-background px-3">
              {withCurrent([60, 120, 300, 600], companion.ambient_photo_seconds).map((n) => <option key={n} value={n}>{n < 60 ? t('patientSettings.seconds', { count: n }) : t('patientSettings.minutes', { count: n / 60 })}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-bold">{t('patientSettings.companionHesitation')}</span>
            <select value={companion.ambient_hesitation_seconds} onChange={(e) => void saveCompanion({ ...companion, ambient_hesitation_seconds: Number(e.target.value) })} className="min-h-11 rounded-md border bg-background px-3" data-testid="companion-hesitation">
              {[2, 4, 6, 10].map((n) => <option key={n} value={n}>{t('patientSettings.seconds', { count: n })}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-bold">{t('patientSettings.companionKeep')}</span>
            <select value={companion.ambient_keep_days} onChange={(e) => void saveCompanion({ ...companion, ambient_keep_days: Number(e.target.value) })} className="min-h-11 rounded-md border bg-background px-3">
              {withCurrent([1, 7, 14, 30], companion.ambient_keep_days).map((n) => <option key={n} value={n}>{t('patientSettings.days', { count: n })}</option>)}
            </select>
          </label>
        </div>
      </Section>
      <Section title={t('patientSettings.devicesTitle')}>
        <div className="flex items-center gap-3" data-testid="glasses-card">
          <span className="v10-tile-icon" aria-hidden><Glasses /></span>
          <div className="flex-1">
            <p className="font-bold">{t('patientSettings.glassesTitle')}</p>
            <p className="text-sm text-muted-foreground">{t('patientSettings.glassesBody')}</p>
          </div>
          <span className="chip-v10">{t('patientSettings.glassesPlanned')}</span>
        </div>
      </Section>
      <Section title={t('patientSettings.viewTitle')}>
        <p className="text-sm text-muted-foreground">{mayChangeView ? t('patientSettings.viewHint') : t('patientSettings.viewReadOnly')}</p>
        <fieldset className="flex flex-col gap-2" disabled={!mayChangeView} data-testid="stage-select">
          {(['well', 'early', 'moderate', 'advanced'] as const).map((s) => (
            <label key={s} className="flex min-h-12 cursor-pointer items-start gap-3">
              <input type="radio" name="stage" value={s} checked={stage === s} onChange={() => void saveStage(s)} className="mt-1 size-6 accent-[var(--primary)]" />
              <span>
                <span className="block font-bold">{t(`patientSettings.view.${s}`)}</span>
                <span className="text-muted-foreground">{t(`patientSettings.view.${s}Desc`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Section>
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
