/** Safe on Windows, macOS and Linux. Keeps ñ and accents. */
export function safeFileName(name: string): string {
  const base = [...name.normalize('NFC').replace(/[<>:"/\\|?*\p{C}]/gu, ' ').replace(/\s+/g, ' ')]
    .slice(0, 80)
    .join('')
    .replace(/^[. ]+|[. ]+$/g, '')
  if (!base) return 'certificate'
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base) ? `_${base}` : base
}

/** One unique name per input, in order. Uniqueness ignores case, as Windows and macOS do. */
export function uniqueFileNames(names: string[], extension: string): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    const base = safeFileName(name)
    let candidate = base
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})`
    used.add(candidate.toLowerCase())
    return candidate + extension
  })
}
