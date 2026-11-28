import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ShieldCheck, ShieldOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { callFunction, errorCode } from '@/lib/functions'
import { register, useCircleCtx } from '@/features/circles/circleContext'
import { ReauthPanel } from '@/features/auth/ReauthPanel'
import { ErrorText, PageHeader, Section } from '@/features/manage/PageHeader'
import { useProfiles } from '@/features/manage/useProfiles'
import { formatDateTime } from '@/features/manage/format'
import { CONSENT_KEYS, LATER_PREFIX, currentState, guardianMayGrant, type ConsentEvent, type ConsentKey } from './consentLogic'

export function ConsentsPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const { circle, reload } = useCircleCtx()
  const ctx = register(circle)
  const [events, setEvents] = useState<ConsentEvent[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [needsReauth, setNeedsReauth] = useState(false)
  const [confirmCore, setConfirmCore] = useState(false)
  const names = useProfiles(events.map((e) => e.actor_user_id))

  const subjectEditable = circle.role === 'subject' && !circle.guardianship_active
  const guardianEditable = circle.is_guardian && circle.guardianship_active

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('consent_events')
      .select('id, key, granted, on_behalf, note, actor_user_id, created_at')
      .eq('circle_id', circle.circle_id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
    setEvents((data ?? []) as ConsentEvent[])
    setLoaded(true)
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  async function change(key: string, granted: boolean) {
    setBusyKey(key)
    setError(null)
    const { error: rpcError } = await supabase.rpc('set_consent', { p_circle_id: circle.circle_id, p_key: key, p_granted: granted })
    setBusyKey(null)
    setConfirmCore(false)
    if (rpcError) {
      const code = errorCode(rpcError)
      if (code === 'reauth_required') setNeedsReauth(true)
      else setError(t(`errors.${code}`, { defaultValue: t('errors.generic') }))
      return
    }
    // Revoking audio_keep deletes kept interview audio right away (§6.1).
    if (key === 'audio_keep' && !granted) await callFunction('purge-audio', { circle_id: circle.circle_id }).catch(() => undefined)
    // Revoking voice_clone deletes the voice at the provider right away (§6.1); the database already blocks its use.
    if (key === 'voice_clone' && !granted) await callFunction('voice', { action: 'purge', circle_id: circle.circle_id }).catch(() => undefined)
    await Promise.all([load(), reload()])
  }

  const who = (e: ConsentEvent) => (e.actor_user_id ? names[e.actor_user_id] || t('unknownPerson') : t('audit.system'))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('consents.title')} intro={t('consents.intro', { context: ctx })} backTo={backTo} />
      {circle.role === 'subject' && circle.guardianship_active && <Section>{t('consents.readOnlyActive_du')}</Section>}
      {guardianEditable && <Section>{t('consents.guardianNote')}</Section>}
      {needsReauth && <ReauthPanel />}
      {error && <ErrorText>{error}</ErrorText>}

      {loaded && (
        <ul className="flex flex-col gap-4">
          {CONSENT_KEYS.map((key) => {
            const on = currentState(events, key)
            const history = events.filter((e) => e.key === key)
            const blockedForGuardian = guardianEditable && !on && !guardianMayGrant(events, key)
            const editable = subjectEditable || (guardianEditable && !blockedForGuardian)
            const Icon = on ? ShieldCheck : ShieldOff
            return (
              <li key={key} data-testid={`consent-${key}`}>
                <Section>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h2 className="flex items-center gap-2 text-xl font-extrabold">
                      <Icon className={on ? 'size-6 text-primary' : 'size-6 text-muted-foreground'} aria-hidden />
                      {t(`consents.keys.${key}.title`)}
                    </h2>
                    <Badge variant={on ? 'default' : 'outline'}>{on ? t('consents.granted') : t('consents.notGranted')}</Badge>
                  </div>
                  <dl className="grid gap-2 text-base sm:grid-cols-[10rem_1fr]">
                    <dt className="font-bold">{t('consents.what')}</dt>
                    <dd className="text-muted-foreground">{t(`consents.keys.${key}.what`)}</dd>
                    <dt className="font-bold">{t('consents.where')}</dt>
                    <dd className="text-muted-foreground">{t(`consents.keys.${key}.where`)}</dd>
                    <dt className="font-bold">{t('consents.requiredFor')}</dt>
                    <dd className="text-muted-foreground">{t(`consents.keys.${key}.for`)}</dd>
                  </dl>

                  {key === 'core_storage' && confirmCore && (
                    <div className="flex flex-col gap-3 rounded-md border-2 border-warning p-4" role="alert">
                      <p className="font-semibold">{t('consents.coreRevokeWarning')}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => void change(key, false)} disabled={busyKey === key}>
                          {t('consents.coreRevokeConfirm')}
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirmCore(false)}>
                          {t('cancel')}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    {editable && !(key === 'core_storage' && confirmCore) && (
                      <Button
                        variant={on ? 'outline' : 'default'}
                        disabled={busyKey === key}
                        onClick={() => (key === 'core_storage' && on ? setConfirmCore(true) : void change(key, !on))}
                      >
                        {on ? t('consents.revoke') : t('consents.grant')}
                      </Button>
                    )}
                    {blockedForGuardian && <Badge variant="outline">{t('consents.notAllowedForGuardian')}</Badge>}
                  </div>

                  <details className="group">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-bold text-primary">
                      <ChevronDown className="size-5 transition-transform group-open:rotate-180" aria-hidden />
                      {t('consents.history')} ({history.length})
                    </summary>
                    {history.length === 0 ? (
                      <p className="text-muted-foreground">{t('consents.noHistory')}</p>
                    ) : (
                      <ol className="mt-2 flex flex-col gap-2">
                        {history.map((e) => (
                          <li key={e.id} className="flex flex-wrap gap-x-3 gap-y-1 border-l-2 pl-3 text-base">
                            <span className="font-bold">{e.granted ? t('consents.granted') : t('consents.notGranted')}</span>
                            <span className="text-muted-foreground">{formatDateTime(e.created_at)}</span>
                            <span>{who(e)}</span>
                            {e.on_behalf && <Badge variant="warning">{t('consents.onBehalf')}</Badge>}
                            {e.note && <span className="w-full text-muted-foreground">„{e.note}“</span>}
                          </li>
                        ))}
                      </ol>
                    )}
                  </details>
                </Section>
              </li>
            )
          })}
        </ul>
      )}

      {loaded && circle.role === 'subject' && (
        <Section title={t('consents.laterTitle')}>
          <p className="text-muted-foreground">{t('consents.laterIntro')}</p>
          <ul className="flex flex-col gap-1">
            {CONSENT_KEYS.filter((k) => k !== 'core_storage').map((key: ConsentKey) => {
              const allowed = currentState(events, LATER_PREFIX + key)
              return (
                <li key={key}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3">
                    <input
                      id={`later-${key}`}
                      type="checkbox"
                      checked={allowed}
                      disabled={!subjectEditable || busyKey === LATER_PREFIX + key}
                      onChange={(e) => void change(LATER_PREFIX + key, e.target.checked)}
                      className="size-6 accent-[var(--primary)]"
                    />
                    <span className="font-bold">{t(`consents.keys.${key}.title`)}</span>
                    <span className="sr-only">{t('consents.laterAllowed')}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
    </div>
  )
}
