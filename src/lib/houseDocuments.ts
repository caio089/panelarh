import { houseSessionToken } from '@/lib/houseAccess'

const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Abre só o PDF do próprio colaborador, via URL assinada e de curta duração. */
export async function openOwnDocument(documentId: string) {
  const houseToken = houseSessionToken()
  if (!houseToken) throw new Error('Sua sessão expirou. Entre novamente.')
  if (!DOCUMENT_ID.test(documentId)) throw new Error('Documento não encontrado.')

  const response = await fetch('/api/rh-documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ action: 'house-view', houseToken, documentId }),
  })
  const payload = await response.json().catch(() => ({})) as { error?: string; viewUrl?: string }
  if (!response.ok) throw new Error(payload.error || 'Não foi possível abrir o documento.')
  if (!payload.viewUrl || !payload.viewUrl.startsWith('https://')) {
    throw new Error('Não foi possível abrir o documento.')
  }

  const popup = window.open(payload.viewUrl, '_blank', 'noopener,noreferrer')
  if (!popup) window.location.assign(payload.viewUrl)
}
