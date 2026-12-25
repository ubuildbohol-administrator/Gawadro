import WorkerScript from './worker?worker&inline'
import type { Reply, Tasks } from './worker'

export interface Job<T> {
  result: Promise<T>
  cancel(): void
}

/** One worker per job, started from a blob so it inherits the page's security policy. Cancel = terminate. */
export function runJob<K extends keyof Tasks>(
  task: K,
  args: Parameters<Tasks[K]>,
  onProgress?: (done: number, total: number) => void,
): Job<Awaited<ReturnType<Tasks[K]>>> {
  const worker = new WorkerScript()
  let cancel = () => {}
  const result = new Promise<Awaited<ReturnType<Tasks[K]>>>((resolve, reject) => {
    cancel = () => reject(new Error('Cancelled.'))
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('progress' in data) onProgress?.(...data.progress)
      else if ('error' in data) reject(new Error(data.error))
      else resolve(data.result as Awaited<ReturnType<Tasks[K]>>)
    }
    worker.onerror = (e) => reject(new Error(e.message || 'The background worker stopped unexpectedly.'))
  }).finally(() => worker.terminate())
  worker.postMessage({ task, args })
  return { result, cancel }
}
