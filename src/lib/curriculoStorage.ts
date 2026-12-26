import { getSupabase } from '@/lib/supabaseClient'

const BUCKET = 'curriculos'
/** Teto depois da compactação. Foto de currículo cabe bem abaixo disso. */
const TARGET_BYTES = 160 * 1024
const HARD_MAX_BYTES = 400 * 1024
const MAX_EDGES = [1080, 900, 720]
const QUALITIES = [0.68, 0.58, 0.48, 0.4]
const PUBLIC_MARKER = `/storage/v1/object/public/${BUCKET}/`

function fileExtension(file: File) {
  const fromName = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() || ''
  if (file.type === 'image/jpeg' || fromName === 'jpg' || fromName === 'jpeg') return 'jpg'
  if (file.type === 'image/png' || fromName === 'png') return 'png'
  if (file.type === 'image/webp' || fromName === 'webp') return 'webp'
  if (file.type === 'image/heic' || file.type === 'image/heif' || fromName === 'heic' || fromName === 'heif') return 'heic'
  return ''
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function resumeFileLabel(file: File | null) {
  if (!file) return 'Nenhuma foto selecionada'
  return `${file.name} · ${formatSize(file.size)} · compacta no envio`
}

export function assertResumeFile(file: File) {
  const ext = fileExtension(file)
  if (!ext || (file.type && file.type !== 'application/octet-stream' && !['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type))) {
    throw new Error('Manda uma foto do currículo (JPG, PNG ou WEBP). PDF e Word pesam demais no armazenamento.')
  }
  if (file.size === 0) throw new Error('A foto está vazia. Selecione outra.')
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('A foto pode ter no máximo 8 MB. O sistema compacta antes de guardar.')
  }
  return ext
}

function pathFromPublicUrl(url: string | null | undefined) {
  if (!url) return ''
  const index = url.indexOf(PUBLIC_MARKER)
  if (index < 0) return ''
  return decodeURIComponent(url.slice(index + PUBLIC_MARKER.length).split('?')[0])
}

const JPEG_MIME = 'image/jpeg'
const ENCODE_TIMEOUT_MS = 15_000

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number, name: string) {
  return new Promise<File | null>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Tempo de compactação excedido.')), ENCODE_TIMEOUT_MS)
    try {
      canvas.toBlob(
        (blob) => {
          clearTimeout(timeout)
          // Unsupported encoders may return PNG; do not relabel those bytes as JPEG.
          if (!blob || blob.size === 0 || blob.type !== JPEG_MIME) {
            resolve(null)
            return
          }
          const stem = name.replace(/\.[^./]+$/, '').trim() || 'curriculo'
          resolve(new File([blob], `${stem.slice(0, 156)}.jpg`, { type: blob.type }))
        },
        JPEG_MIME,
        quality,
      )
    } catch (error) {
      clearTimeout(timeout)
      reject(error)
    }
  })
}

async function decodeResume(file: File) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      // Some mobile browsers decode a camera image only via an HTML image.
    }
  }

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Tempo de leitura excedido.')), ENCODE_TIMEOUT_MS)
      image.onload = () => { clearTimeout(timeout); resolve() }
      image.onerror = () => { clearTimeout(timeout); reject(new Error('Foto inválida.')) }
      image.src = url
    })
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

function drawResume(source: CanvasImageSource, width: number, height: number, maxEdge: number) {
  if (width <= 0 || height <= 0) throw new Error('Foto inválida.')
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Não foi possível compactar esta foto. Tente outra.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Compacta a foto exclusivamente em JPEG, aceito pelo armazenamento. */
export async function prepareResumeFile(file: File) {
  assertResumeFile(file)

  let best: File | null = null
  try {
    const decoded = await decodeResume(file)
    try {
      for (const edge of MAX_EDGES) {
        const canvas = drawResume(decoded.source, decoded.width, decoded.height, edge)
        for (const quality of QUALITIES) {
          const candidate = await canvasToJpeg(canvas, quality, file.name)
          if (!candidate) continue
          if (!best || candidate.size < best.size) best = candidate
          if (candidate.size <= TARGET_BYTES) return candidate
        }
      }
    } finally {
      decoded.close()
    }
  } catch {
    throw new Error('Não deu para ler ou compactar esta foto. Tire de novo em JPG ou PNG, bem nítida.')
  }

  if (!best) throw new Error('Não foi possível converter esta foto em JPG. Tente outra.')
  if (best.size > HARD_MAX_BYTES) {
    throw new Error('A foto ainda ficou pesada depois de compactar. Tire mais de longe ou em um ambiente mais claro.')
  }
  return best
}

export async function uploadCurriculo(file: File, vagaId: string) {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Não foi possível anexar o currículo neste ambiente.')
  const ready = await prepareResumeFile(file)
  const path = `${vagaId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, ready, {
    upsert: false,
    contentType: JPEG_MIME,
  })
  if (error) throw new Error('Não foi possível enviar o currículo. Tente outra foto.')
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path)
  return { url: data.publicUrl, nome: ready.name.slice(0, 160) }
}

export async function deleteCurriculo(url: string | null | undefined) {
  const path = pathFromPublicUrl(url)
  if (!path) return
  const supabase = getSupabase()
  if (!supabase) return
  await supabase.storage.from(BUCKET).remove([path])
}

export async function deleteCurriculosDaVaga(vagaId: string, urls: Array<string | null | undefined> = []) {
  const supabase = getSupabase()
  if (!supabase || !vagaId) return
  const fromUrls = urls.map(pathFromPublicUrl).filter(Boolean)
  const { data } = await supabase.storage.from(BUCKET).list(vagaId, { limit: 200 })
  const fromFolder = (data ?? []).map((item) => `${vagaId}/${item.name}`)
  const paths = [...new Set([...fromUrls, ...fromFolder])]
  if (paths.length === 0) return
  await supabase.storage.from(BUCKET).remove(paths)
}
