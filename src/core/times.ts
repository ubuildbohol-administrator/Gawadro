import type { Rec } from './match'

/** Submission times as sortable numbers. If day/month order cannot be known, times are left out. */
export function parseTimes(recs: Rec[]): Map<Rec, number> {
  const slash = recs.flatMap((r) => {
    const m = /^\s*(\d{1,2})[/-](\d{1,2})[/-]\d{4}/.exec(r.time)
    return m ? [[Number(m[1]), Number(m[2])] as const] : []
  })
  const dayFirst = slash.some(([a]) => a > 12)
  const monthFirst = slash.some(([, b]) => b > 12)
  const result = new Map<Rec, number>()
  for (const r of recs) {
    const iso = /^\s*(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(r.time)
    const local = /^\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(r.time)
    let date: [number, number, number]
    if (iso) date = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    else if (local && dayFirst !== monthFirst) {
      const [a, b, y] = [Number(local[1]), Number(local[2]), Number(local[3])]
      date = dayFirst ? [y, b, a] : [y, a, b]
    } else continue
    const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?/i.exec(r.time)
    let hour = Number(t?.[1] ?? 0)
    if (t?.[4]) hour = (hour % 12) + (t[4].toLowerCase() === 'p' ? 12 : 0)
    result.set(r, Date.UTC(date[0], date[1] - 1, date[2], hour, Number(t?.[2] ?? 0), Number(t?.[3] ?? 0)))
  }
  return result
}

/** Latest by time. Falls back to the last row when any time is missing or unclear. */
export function latest(recs: Rec[], times: Map<Rec, number>): Rec | null {
  if (!recs.length) return null
  const byRow = [...recs].sort((a, b) => a.row - b.row)
  if (!byRow.every((r) => times.has(r))) return byRow.at(-1)!
  return byRow.reduce((best, r) => (times.get(r)! >= times.get(best)! ? r : best))
}
