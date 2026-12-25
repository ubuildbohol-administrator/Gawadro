import { useEffect, useState } from 'preact/hooks'
import { FONT_IDS, type Background, type Design, type FontId, type FontMetrics } from '../core/design'
import { exifOrientation } from '../core/image'
import type { FontBytes } from '../pdf/build'
import { loadFontBytes, metricsOf, parseFont } from '../pdf/fonts'

export interface LoadedFonts {
  bytes: FontBytes
  metrics: Record<FontId, FontMetrics>
}

/** Loads all certificate fonts once and registers them with the browser for the preview. */
export function useFonts(): { fonts: LoadedFonts | null; error: string } {
  const [state, setState] = useState<{ fonts: LoadedFonts | null; error: string }>({ fonts: null, error: '' })
  useEffect(() => {
    void (async () => {
      try {
        const bytes: FontBytes = {}
        const metrics = {} as LoadedFonts['metrics']
        for (const id of FONT_IDS) {
          const b = (bytes[id] = await loadFontBytes(id))
          metrics[id] = metricsOf(parseFont(b))
          document.fonts.add(await new FontFace(`cert-${id}`, b as BufferSource).load())
        }
        setState({ fonts: { bytes, metrics }, error: '' })
      } catch (e) {
        setState({ fonts: null, error: `The certificate fonts could not be loaded. Reload the page. (${(e as Error).message})` })
      }
    })()
  }, [])
  return state
}

/** Only the fonts this design uses, to keep the message to the worker small. */
export function fontsFor(design: Design, all: FontBytes): FontBytes {
  return Object.fromEntries(design.fields.map((f) => [f.font, all[f.font]]))
}

/** Image URL for the preview. Templates need none. */
export function useBackgroundUrl(bg: Background): { url: string; error: string } {
  const [state, setState] = useState({ url: '', error: '' })
  useEffect(() => {
    let url = ''
    let stale = false
    setState({ url: '', error: '' })
    if (bg.type === 'template') return
    void (async () => {
      const blob = bg.type === 'pdf' ? await renderPdf(bg.bytes) : new Blob([bg.bytes as BlobPart], { type: `image/${bg.type === 'jpg' ? 'jpeg' : 'png'}` })
      if (stale) return
      url = URL.createObjectURL(blob)
      setState({ url, error: '' })
    })().catch(() => !stale && setState({ url: '', error: 'The background could not be previewed. Check an exported certificate before using it.' }))
    return () => {
      stale = true
      URL.revokeObjectURL(url)
    }
  }, [bg.type === 'template' ? null : bg.bytes]) // not the whole object, so dragging does not reload the image
  return state
}

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image conversion failed.'))), type, 0.95))

async function renderPdf(bytes: Uint8Array): Promise<Blob> {
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'),
  ])
  pdfjs.GlobalWorkerOptions.workerPort ??= new PdfWorker()
  const task = pdfjs.getDocument({ data: bytes.slice() })
  try {
    const page = await (await task.promise).getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 1600 / Math.max(base.width, base.height) })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    // Annotations and form fields are not part of the exported background, so do not show them.
    await page.render({ canvas, viewport, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise
    return await toBlob(canvas, 'image/png')
  } finally {
    await task.destroy()
  }
}

/** Phone photos can be stored sideways with a rotate flag that PDFs ignore. Rewrites those upright. */
export async function uprightJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  if (exifOrientation(bytes) <= 1) return bytes
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }))
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  return new Uint8Array(await (await toBlob(canvas, 'image/jpeg')).arrayBuffer())
}

export function download(blob: Blob, fileName: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export async function readUpload(file: File, maxMb: number): Promise<Uint8Array> {
  if (file.size > maxMb * 1e6) throw new Error(`"${file.name}" is larger than ${maxMb} MB.`)
  return new Uint8Array(await file.arrayBuffer())
}
