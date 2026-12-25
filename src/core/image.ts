/** EXIF orientation of a JPEG (1 = upright). PDFs ignore this tag but browsers obey it. */
export function exifOrientation(b: Uint8Array): number {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    for (let p = 2; view.getUint8(p) === 0xff && view.getUint8(p + 1) !== 0xda; p += 2 + view.getUint16(p + 2)) {
      if (view.getUint8(p + 1) !== 0xe1 || view.getUint32(p + 4) !== 0x45786966) continue // "Exif"
      const tiff = p + 10
      const little = view.getUint16(tiff) === 0x4949
      const ifd = tiff + view.getUint32(tiff + 4, little)
      for (let i = 0, n = view.getUint16(ifd, little); i < n; i++) {
        const entry = ifd + 2 + i * 12
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little)
      }
    }
  } catch {
    // Truncated metadata: treat as upright. The image decoder reports a damaged file itself.
  }
  return 1
}
