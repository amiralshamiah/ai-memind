import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

const signInWithOtp = vi.fn()

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { signInWithOtp: (...args: unknown[]) => signInWithOtp(...args) } },
}))
vi.mock('./authContext', () => ({ useAuth: () => ({ session: null, loading: false }) }))

import { LoginPage } from './LoginPage'

function renderPage() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  )
}

describe('LoginPage', () => {
  beforeEach(() => signInWithOtp.mockReset())

  it('rejects an invalid email without calling the server', async () => {
    renderPage()
    await userEvent.type(screen.getByLabelText('E-Mail-Adresse'), 'kein-email')
    await userEvent.click(screen.getByRole('button', { name: 'Anmeldelink senden' }))
    expect(screen.getByRole('alert')).toHaveTextContent('gültige E-Mail-Adresse')
    expect(signInWithOtp).not.toHaveBeenCalled()
  })

  it('sends a magic link and confirms', async () => {
    signInWithOtp.mockResolvedValue({ error: null })
    renderPage()
    await userEvent.type(screen.getByLabelText('E-Mail-Adresse'), 'peter.brandt@demo.memind.test')
    await userEvent.click(screen.getByRole('button', { name: 'Anmeldelink senden' }))
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'peter.brandt@demo.memind.test',
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    })
    expect(await screen.findByText('Bitte schauen Sie in Ihr Postfach')).toBeInTheDocument()
  })

  it('shows a calm error if sending fails', async () => {
    signInWithOtp.mockResolvedValue({ error: new Error('rate limit') })
    renderPage()
    await userEvent.type(screen.getByLabelText('E-Mail-Adresse'), 'a@b.de')
    await userEvent.click(screen.getByRole('button', { name: 'Anmeldelink senden' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nicht gesendet werden')
  })

  it('states the intended purpose', () => {
    renderPage()
    expect(screen.getByText(/stellt keine Diagnosen/)).toBeInTheDocument()
  })
})
