import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Mail } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useCircle } from '@/features/circles/circleContext'
import { EmptyState } from '@/features/shell/EmptyState'
import { PageHeader } from '@/features/manage/PageHeader'
import { formatDate } from '@/features/manage/format'

interface OpenMessage {
  id: string
  title: string
  text: string | null
  audio_path: string | null
  opened_at: string | null
}

/** Family: sealed messages for me that are open now. RLS hides everything else (§3). */
export function MessagesPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation('legacy')
  const circle = useCircle()
  const name = circle.nickname ?? circle.subject_name.split(' ')[0]!
  const [messages, setMessages] = useState<OpenMessage[] | null>(null)
  const [audio, setAudio] = useState<Record<string, string>>({})

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('sealed_messages').select('id, title, text, audio_path, opened_at').eq('circle_id', circle.circle_id).order('created_at')
      const list = (data ?? []) as OpenMessage[]
      setMessages(list)
      for (const m of list) if (!m.opened_at) await supabase.rpc('open_sealed_message', { p_id: m.id })
      const urls: Record<string, string> = {}
      for (const m of list.filter((x) => x.audio_path)) {
        const { data: signed } = await supabase.storage.from('audio').createSignedUrl(m.audio_path!, 600)
        if (signed) urls[m.id] = signed.signedUrl
      }
      setAudio(urls)
    })()
  }, [circle.circle_id])

  return (
    <div className="flex flex-col gap-6" data-testid="messages-page">
      <PageHeader title={t('messages.title')} intro={t('messages.intro', { name })} backTo={backTo} />
      {messages && messages.length === 0 ? (
        <EmptyState icon={Mail} title={t('messages.title')} body={t('messages.empty')} />
      ) : (
        <ul className="flex flex-col gap-4">
          {(messages ?? []).map((m) => (
            <li key={m.id} className="flex flex-col gap-3 rounded-card border bg-card p-5" data-testid="open-message">
              <h2 className="text-xl font-extrabold">{m.title}</h2>
              {m.text && <p className="text-lg whitespace-pre-line">{m.text}</p>}
              {audio[m.id] && <audio controls src={audio[m.id]} className="w-full" />}
              {m.opened_at && <p className="text-sm text-muted-foreground">{t('messages.from', { date: formatDate(m.opened_at) })}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
