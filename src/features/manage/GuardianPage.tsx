import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Circle, Scale } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { useAuth } from '@/features/auth/authContext'
import { register, useCircleCtx } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from './PageHeader'
import { useProfiles } from './useProfiles'
import { formatDate } from './format'

interface Guardianship {
  guardian_user_id: string
  active: boolean
  activated_at: string | null
  doctor_confirmed_by: string | null
  doctor_confirmed_at: string | null
  family_confirmed_by: string | null
  family_confirmed_at: string | null
}

function Step({ done, label, status }: { done: boolean; label: string; status: string }) {
  return (
    <li className="flex flex-wrap items-center gap-3">
      {done ? <CheckCircle2 className="size-6 text-primary" aria-hidden /> : <Circle className="size-6 text-muted-foreground" aria-hidden />}
      <span className="font-bold">{label}</span>
      <Badge variant={done ? 'default' : 'outline'}>{status}</Badge>
    </li>
  )
}

export function GuardianPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const { session } = useAuth()
  const { circle, reload } = useCircleCtx()
  const me = session?.user.id
  const [g, setG] = useState<Guardianship | null>(null)
  const [family, setFamily] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const names = useProfiles([...family, g?.guardian_user_id])

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('guardianship')
      .select('guardian_user_id, active, activated_at, doctor_confirmed_by, doctor_confirmed_at, family_confirmed_by, family_confirmed_at')
      .eq('circle_id', circle.circle_id)
      .maybeSingle()
    setG((data as Guardianship | null) ?? null)
    if (circle.role === 'subject') {
      const { data: fam } = await supabase.from('circle_members').select('user_id').eq('circle_id', circle.circle_id).eq('role', 'family')
      setFamily((fam ?? []).map((f) => f.user_id as string))
    }
  }, [circle.circle_id, circle.role])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function run(fn: () => PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError(null)
    const { error: rpcError } = await fn()
    setBusy(false)
    if (rpcError) return setError(t(`errors.${errorCode(rpcError)}`, { defaultValue: t('errors.generic') }))
    await Promise.all([load(), reload()])
  }

  const guardianName = g ? names[g.guardian_user_id] || t('unknownPerson') : ''
  const canConfirm =
    g && !g.active && ((circle.role === 'doctor' && !g.doctor_confirmed_at) || (circle.role === 'family' && me !== g.guardian_user_id && !g.family_confirmed_at))
  const alreadyConfirmed = g && (g.doctor_confirmed_by === me || g.family_confirmed_by === me)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('guardian.title')} intro={t('guardian.intro', { context: register(circle) })} backTo={backTo} />
      {error && <ErrorText>{error}</ErrorText>}

      <Section>
        <p className="text-lg font-extrabold" data-testid="guardian-current">
          {g ? t('guardian.current', { name: guardianName }) : t('guardian.none')}
        </p>
        {g && <Badge variant={g.active ? 'default' : 'outline'}>{g.active && g.activated_at ? t('guardian.active', { date: formatDate(g.activated_at) }) : t('guardian.inactive')}</Badge>}
        {g?.guardian_user_id === me && <p>{t('guardian.youAreGuardian')}</p>}

        {circle.role === 'subject' && !circle.guardianship_active && (
          family.length === 0 ? (
            <p className="text-muted-foreground">{t('guardian.noFamily_du')}</p>
          ) : (
            <fieldset className="flex flex-col gap-1" disabled={busy}>
              <legend className="mb-2 font-bold">{t('guardian.choose')}</legend>
              {[...family, null].map((id) => (
                <label key={id ?? 'none'} className="flex min-h-12 cursor-pointer items-center gap-3">
                  <input
                    type="radio"
                    name="guardian"
                    checked={(g?.guardian_user_id ?? null) === id}
                    onChange={() => void run(() => supabase.rpc('set_guardian', { p_circle_id: circle.circle_id, p_user_id: id }))}
                    className="size-6 accent-[var(--primary)]"
                  />
                  {id ? names[id] || t('unknownPerson') : t('guardian.chooseNone')}
                </label>
              ))}
            </fieldset>
          )
        )}
      </Section>

      {g && (
        <Section title={t('guardian.steps')}>
          <ol className="flex flex-col gap-3">
            <Step done={Boolean(g.doctor_confirmed_at)} label={t('guardian.stepDoctor')} status={t(g.doctor_confirmed_at ? 'guardian.done' : 'guardian.open')} />
            <Step done={Boolean(g.family_confirmed_at)} label={t('guardian.stepFamily')} status={t(g.family_confirmed_at ? 'guardian.done' : 'guardian.open')} />
          </ol>
          {canConfirm && (
            <div className="flex flex-col gap-3 rounded-md bg-secondary p-4">
              <p>{t('guardian.confirmIntro', { name: guardianName })}</p>
              <Button className="self-start" disabled={busy} onClick={() => void run(() => supabase.rpc('confirm_guardianship', { p_circle_id: circle.circle_id }))}>
                {t('guardian.confirm')}
              </Button>
            </div>
          )}
          {alreadyConfirmed && !g.active && <p className="text-muted-foreground">{t('guardian.alreadyConfirmed')}</p>}
        </Section>
      )}

      <p className="flex max-w-prose gap-2 text-sm text-muted-foreground">
        <Scale className="size-5 shrink-0" aria-hidden />
        {t('guardian.legal')}
      </p>
    </div>
  )
}
