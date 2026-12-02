/// <reference lib="webworker" />
import type { WorkerRequest, WorkerResponse } from '@/types'
import { processBuffer } from './pipeline'

declare const self: DedicatedWorkerGlobalScope

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(msg, transfer)

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  const { taskId } = req
  let last = 0
  const progress = (p: number, stage: string) => {
    // Throttle progress messages to keep the main thread quiet.
    const now = performance.now()
    if (now - last > 50 || p >= 1) {
      last = now
      post({ type: 'progress', taskId, progress: p, stage })
    }
  }
  try {
    if (req.type === 'process') {
      const result = await processBuffer(req.buffer, req.name, req.options, progress)
      // Transfer (not copy) the optimized bytes back to the main thread.
      post({ type: 'result', taskId, result }, result.output ? [result.output] : [])
    } else {
      // The conversion engine is loaded only when the user converts something.
      const { runConversion } = await import('@/converters/run')
      const result = await runConversion(req.job, progress)
      post(
        { type: 'result', taskId, result },
        result.outputs.map((o) => o.buffer),
      )
    }
  } catch (err) {
    post({ type: 'error', taskId, message: err instanceof Error ? err.message : String(err) })
  }
}
