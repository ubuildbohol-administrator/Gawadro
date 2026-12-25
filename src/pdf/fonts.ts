import * as fontkit from 'fontkit'
import type { FontId, FontMetrics } from '../core/design'
import { fromBase64 } from '../core/project'

export const FONT_LABELS: Record<FontId, string> = {
  sans: 'Noto Sans',
  sansBold: 'Noto Sans Bold',
  serif: 'Noto Serif',
  serifBold: 'Noto Serif Bold',
  script: 'Great Vibes (script)',
  display: 'Playfair Display Bold',
  roman: 'Cinzel (capitals)',
  wide: 'Montserrat Extra Bold',
}

// Inlined as script chunks, because the security policy blocks every fetch, even to our own site.
const loaders: Record<FontId, () => Promise<{ default: string }>> = {
  sans: () => import('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?inline'),
  sansBold: () => import('@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf?inline'),
  serif: () => import('@expo-google-fonts/noto-serif/400Regular/NotoSerif_400Regular.ttf?inline'),
  serifBold: () => import('@expo-google-fonts/noto-serif/700Bold/NotoSerif_700Bold.ttf?inline'),
  script: () => import('@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf?inline'),
  display: () => import('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf?inline'),
  roman: () => import('@expo-google-fonts/cinzel/600SemiBold/Cinzel_600SemiBold.ttf?inline'),
  wide: () => import('@expo-google-fonts/montserrat/800ExtraBold/Montserrat_800ExtraBold.ttf?inline'),
}

export async function loadFontBytes(id: FontId): Promise<Uint8Array> {
  const dataUrl = (await loaders[id]()).default
  return fromBase64(dataUrl.slice(dataUrl.indexOf(',') + 1))
}

/** The PDF writer places letters by plain width, so kerning and ligatures are off everywhere. */
export const FEATURES = { kern: false, liga: false, clig: false, calt: false }

export type Font = ReturnType<typeof parseFont>
export function parseFont(bytes: Uint8Array) {
  const font = fontkit.create(bytes)
  if (!('layout' in font)) throw new Error('Font collections are not supported.')
  return font
}

export function metricsOf(font: Font): FontMetrics {
  return {
    width: (line) => font.layout(line, FEATURES).glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) / font.unitsPerEm,
    missing: (text) => [...new Set(text)].filter((ch) => ch !== '\n' && !font.hasGlyphForCodePoint(ch.codePointAt(0)!)),
  }
}
