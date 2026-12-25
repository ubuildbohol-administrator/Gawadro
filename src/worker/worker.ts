import { exportCertificates, inspectBackground } from '../pdf/build'
import { buildExcel, buildWord } from './documents'
import { parseFile } from './parse'

const tasks = { parseFile, inspectBackground, exportCertificates, buildExcel, buildWord }
export type Tasks = typeof tasks
export type Reply = { progress: [number, number] } | { result: unknown } | { error: string }

self.onmessage = async ({ data }: MessageEvent<{ task: keyof Tasks; args: unknown[] }>) => {
  const reply = (r: Reply) => self.postMessage(r)
  try {
    const run = tasks[data.task] as (...args: unknown[]) => Promise<unknown>
    const progress = (done: number, total: number) => reply({ progress: [done, total] })
    reply({ result: await run(...data.args, ...(data.task === 'exportCertificates' ? [progress] : [])) })
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) })
  }
}
