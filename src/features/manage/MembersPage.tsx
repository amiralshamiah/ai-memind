import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Link2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { errorCode } from '@/lib/functions'
import { canManage, register, useCircleCtx } from '@/features/circles/circleContext'
import { ErrorText, PageHeader, Section } from './PageHeader'
import { useProfiles } from './useProfiles'
import { formatDate } from './format'

interface Member {
  user_id: string
  role: 'subject' | 'family' | 'doctor'
  is_guardian: boolean
}
interface Invite {
  id: string
  role: 'family' | 'doctor'
  email: string | null
  expires_at: string
  accepted_by: string | null
}

export function MembersPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const { circle, reload } = useCircleCtx()
  const manager = canManage(circle)
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [role, setRole] = useState<'family' | 'doctor'>('family')
  const [email, setEmail] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const names = useProfiles(members.map((m) => m.user_id))

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase.from('circle_members').select('user_id, role, is_guardian').eq('circle_id', circle.circle_id).order('created_at'),
      supabase
        .from('invites')
        .select('id, role, email, expires_at, accepted_by')
        .eq('circle_id', circle.circle_id)
        .is('accepted_by', null)
        .order('created_at', { ascending: false }),
    ])
    setMembers((m.data ?? []) as Member[])
    setInvites(((i.data ?? []) as Invite[]).filter((x) => new Date(x.expires_at) > new Date()))
  }, [circle.circle_id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  const fail = (e: unknown) => setError(t(`errors.${errorCode(e)}`, { defaultValue: t('errors.generic') }))

  async function createInvite(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setCopied(false)
    const { data, error: rpcError } = await supabase.rpc('create_invite', { p_circle_id: circle.circle_id, p_role: role, p_email: email || null })
    if (rpcError) return fail(rpcError)
    setLink(`${window.location.origin}/einladung/${data as string}`)
    setEmail('')
    await load()
  }

  async function revokeInvite(id: string) {
    const { error: delError } = await supabase.from('invites').delete().eq('id', id)
    if (delError) return fail(delError)
    await load()
  }

  async function remove(userId: string) {
    const { error: rpcError } = await supabase.rpc('remove_member', { p_circle_id: circle.circle_id, p_user_id: userId })
    setConfirmRemove(null)
    if (rpcError) return fail(rpcError)
    await Promise.all([load(), reload()])
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const roleLabel = (r: Member['role']) => t(r === 'subject' ? 'members.roleSubject' : r === 'family' ? 'members.roleFamily' : 'members.roleDoctor')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('members.title')} intro={t('members.intro', { context: register(circle) })} backTo={backTo} />
      {error && <ErrorText>{error}</ErrorText>}
      <Section>
        <ul className="flex flex-col divide-y">
          {members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{names[m.user_id] || t('unknownPerson')}</span>
                <Badge variant="outline">{roleLabel(m.role)}</Badge>
                {m.is_guardian && <Badge>{t('members.guardianBadge')}</Badge>}
              </div>
              {manager && m.role !== 'subject' && (
                confirmRemove === m.user_id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{t('members.removeConfirm', { name: names[m.user_id] || t('unknownPerson') })}</span>
                    <Button variant="outline" size="sm" onClick={() => void remove(m.user_id)}>
                      {t('members.remove')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>
                      {t('cancel')}
                    </Button>
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(m.user_id)}>
                    {t('members.remove')}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      </Section>

      {manager && (
        <Section title={t('members.inviteTitle')}>
          <form onSubmit={createInvite} className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-role">{t('members.inviteRole')}</Label>
                <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as 'family' | 'doctor')}>
                  <option value="family">{t('members.roleFamily')}</option>
                  <option value="doctor">{t('members.roleDoctor')}</option>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="invite-email">{t('members.inviteEmail')}</Label>
                <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <Button type="submit" className="self-start">
              <Link2 aria-hidden />
              {t('members.inviteCreate')}
            </Button>
          </form>
          {link && (
            <div className="flex flex-col gap-2 rounded-md bg-secondary p-4">
              <Label htmlFor="invite-link">{t('members.inviteLink')}</Label>
              <div className="flex flex-wrap gap-2">
                <Input id="invite-link" readOnly value={link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 font-mono text-sm" data-testid="invite-link" />
                <Button variant="outline" onClick={() => void copy()}>
                  <Copy aria-hidden />
                  {copied ? t('copied') : t('copy')}
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">{t('members.inviteLinkHint')}</p>
            </div>
          )}
        </Section>
      )}

      <Section title={t('members.pending')}>
        {invites.length === 0 ? (
          <p className="text-muted-foreground">{t('members.noPending')}</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{t(i.role === 'family' ? 'members.roleFamily' : 'members.roleDoctor')}</Badge>
                  {i.email && <span className="break-all">{i.email}</span>}
                  <span className="text-muted-foreground">{t('members.expires', { date: formatDate(i.expires_at) })}</span>
                </span>
                {manager && (
                  <Button variant="ghost" size="sm" onClick={() => void revokeInvite(i.id)}>
                    {t('members.revokeInvite')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
