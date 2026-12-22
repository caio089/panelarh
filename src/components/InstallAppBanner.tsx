import { useEffect, useState } from 'react'
import { Download, PlusSquare, Share } from 'lucide-react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
}

function isIosSafari() {
  const agent = window.navigator.userAgent
  const ios = /iphone|ipad|ipod/i.test(agent)
  const safari = /safari/i.test(agent) && !/crios|fxios|edgios|android/i.test(agent)
  return ios && safari
}

/** Convite para instalar o painel da casa na tela inicial (Android, desktop e iOS). */
export function InstallAppBanner() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  const [iosHint, setIosHint] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (isStandalone()) {
      setInstalled(true)
      return
    }
    setIosHint(isIosSafari())

    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setPromptEvent(null)
      setInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed || (!promptEvent && !iosHint)) return null

  async function install() {
    if (!promptEvent) return
    setBusy(true)
    try {
      await promptEvent.prompt()
      await promptEvent.userChoice
      setPromptEvent(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className="mt-6 rounded-2xl border border-[var(--pv-line)] bg-[var(--pv-surface)] p-4 shadow-xl">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-[var(--pv-terracotta)]">App da casa</p>
      <h2 className="mt-1 font-display text-lg text-[var(--pv-ink)]">Instale o painel no celular</h2>
      {iosHint ? (
        <p className="mt-2 text-sm leading-relaxed text-[var(--pv-muted)]">
          No Safari, toque em <Share size={14} className="inline align-text-bottom" /> Compartilhar e depois em
          {' '}
          <PlusSquare size={14} className="inline align-text-bottom" /> Adicionar à Tela de Início.
          Cada pessoa entra com o próprio login e só vê o que é dela.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm leading-relaxed text-[var(--pv-muted)]">
            Fica na tela inicial, como um aplicativo. O acesso continua com senha: ninguém vê documento de outra pessoa.
          </p>
          <button
            type="button"
            onClick={() => void install()}
            disabled={busy}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[var(--pv-navy)] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
          >
            <Download size={16} />
            {busy ? 'Abrindo…' : 'Adicionar à tela inicial'}
          </button>
        </>
      )}
    </aside>
  )
}
