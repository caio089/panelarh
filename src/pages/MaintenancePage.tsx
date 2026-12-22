import { Navigate } from 'react-router-dom'
import { Wrench } from 'lucide-react'
import { PageHeader } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'

/** Placeholder da manutenção de patrimônio, pedido pelos áudios da casa. */
export function MaintenancePage() {
  const { isGerente, isAdmin } = useAuth()
  if (!isGerente && !isAdmin) return <Navigate to="/admin/login" replace />

  return (
    <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-8">
      <PageHeader
        eyebrow="Patrimônio"
        title="Manutenções da casa"
        description="O gerente registra o equipamento, o prestador, a nota fiscal e quem mexeu. Esta etapa entra em seguida."
      />
      <div className="mt-6 rounded-2xl bg-[var(--pv-surface)] p-6 shadow-xl">
        <Wrench className="text-[var(--pv-terracotta)]" size={28} />
        <p className="mt-3 font-display text-2xl text-[var(--pv-ink)]">Cadastro de equipamentos</p>
        <ul className="mt-4 space-y-2 text-sm leading-relaxed text-[var(--pv-muted)]">
          <li>Cada máquina ganha ficha e etiqueta de identificação.</li>
          <li>Toda manutenção pedida precisa ser lançada, com o prestador que fez o serviço.</li>
          <li>A nota fiscal fica anexada como comprovante.</li>
          <li>O histórico mostra quando mexeram e quem mexeu.</li>
        </ul>
      </div>
    </div>
  )
}
