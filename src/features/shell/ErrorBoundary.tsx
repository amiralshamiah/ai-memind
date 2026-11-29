import { Component, type ErrorInfo, type ReactNode } from 'react'
import i18n from '@/i18n'

const RELOADED = 'memind:chunk-reload'

/** After an update the browser may still ask for old code files: one automatic reload fixes that. */
function isChunkError(err: Error) {
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(err.message)
}

/** Last safety net: a calm message instead of a blank page; the details help when reporting a problem. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Memind error', error, info.componentStack)
    try {
      if (isChunkError(error) && !sessionStorage.getItem(RELOADED)) {
        sessionStorage.setItem(RELOADED, '1')
        window.location.reload()
      }
    } catch {
      // storage blocked: show the message below
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    const t = i18n.t.bind(i18n)
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-6" role="alert">
        <h1 className="text-3xl font-extrabold">{t('common:errors.crashTitle')}</h1>
        <p className="text-lg">{t('common:errors.crashBody')}</p>
        <button
          type="button"
          className="min-h-12 self-start rounded-md bg-primary px-5 font-bold text-primary-foreground"
          onClick={() => {
            try {
              sessionStorage.removeItem(RELOADED)
            } catch {
              // ignore
            }
            window.location.assign('/')
          }}
        >
          {t('common:errors.reload')}
        </button>
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t('common:errors.details')}</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words">{this.state.error.message}</pre>
        </details>
      </main>
    )
  }
}
