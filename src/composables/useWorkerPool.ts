import { WorkerPool } from '@/utils/workerPool'

let pool: WorkerPool | undefined

/** Shared, lazily created pool sized to the device's logical CPU count. */
export function useWorkerPool(): WorkerPool {
  pool ??= new WorkerPool(
    () =>
      new Worker(new URL('../workers/optimizer.worker.ts', import.meta.url), {
        type: 'module',
        name: 'slimfile-optimizer',
      }),
    Math.max(1, navigator.hardwareConcurrency || 4),
  )
  return pool
}
