import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Download, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { callFunction, errorCode } from '@/lib/functions'
import { useCircle } from '@/features/circles/circleContext'
import { ReauthPanel } from '@/features/auth/ReauthPanel'
import { ErrorText, PageHeader, Section } from './PageHeader'

export function DataPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('manage')
  const circle = useCircle()
  const navigate = useNavigate()
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null)
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [needsReauth, setNeedsReauth] = useState(false)

  const fail = (err: unknown) => {
    const code = errorCode(err)
    if (code === 'reauth_required') setNeedsReauth(true)
    else setError(t(`errors.${code}`, { defaultValue: t('errors.generic') }))
  }

  async function exportData() {
    setBusy('export')
    setError(null)
    try {
      const data = await callFunction<unknown>('export-circle', { circle_id: circle.circle_id })
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `memind-export-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  async function deleteAll() {
    setBusy('delete')
    setError(null)
    try {
      await callFunction('delete-circle', { circle_id: circle.circle_id, confirm_name: confirm })
      navigate('/', { replace: true })
    } catch (err) {
      fail(err)
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('data.title')} backTo={backTo} />
      {needsReauth && <ReauthPanel />}
      {error && <ErrorText>{error}</ErrorText>}
      <Section title={t('data.exportTitle')}>
        <p className="text-muted-foreground">{t('data.exportBody')}</p>
        <Button className="self-start" onClick={() => void exportData()} disabled={busy !== null}>
          <Download aria-hidden />
          {busy === 'export' ? t('data.exporting') : t('data.export')}
        </Button>
      </Section>
      <Section title={t('data.deleteTitle')} className="border-destructive/40">
        <p className="text-muted-foreground">{t('data.deleteBody')}</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirm-name">{t('data.deleteConfirmLabel', { name: circle.subject_name })}</Label>
          <Input id="confirm-name" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="max-w-md" />
        </div>
        <Button
          variant="destructive"
          className="self-start"
          disabled={busy !== null || confirm.trim() !== circle.subject_name.trim()}
          onClick={() => void deleteAll()}
        >
          <Trash2 aria-hidden />
          {busy === 'delete' ? t('data.deleting') : t('data.delete')}
        </Button>
      </Section>
    </div>
  )
}
