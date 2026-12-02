import type {
  OptimizeOptions,
  ProcessResult,
  WorkerRequest,
  WorkerResponse,
  WorkerTask,
} from '@/types'
import type { ConvertJob, ConvertResult } from '@/types/convert'

type ProgressFn = (progress: number, stage: string) => void

export interface PoolTask {
  name: string
  buffer: ArrayBuffer
  options: OptimizeOptions
  onProgress?: ProgressFn
}

interface Pending {
  id: number
  task: WorkerTask
  transfer: Transferable[]
  onProgress?: ProgressFn
  resolve: (r: unknown) => void
  reject: (e: Error) => void
}

interface Slot {
  worker: Worker
  task?: Pending
}

/**
 * A fixed-size pool of workers with a FIFO task queue, shared by optimization and conversion.
 * Workers are created lazily (so WASM is only compiled when needed) and reused.
 * Input buffers are transferred to the worker, so the caller must not use them afterwards.
 */
export class WorkerPool {
  private readonly slots: Slot[] = []
  private readonly queue: Pending[] = []
  private nextId = 1

  constructor(
    private readonly createWorker: () => Worker,
    readonly size: number = Math.max(1, globalThis.navigator?.hardwareConcurrency ?? 4),
  ) {}

  /** Optimizes one file. */
  run(task: PoolTask): Promise<ProcessResult> {
    const { onProgress, ...rest } = task
    return this.submit(
      { type: 'process', ...rest },
      [task.buffer],
      onProgress,
    ) as Promise<ProcessResult>
  }

  /** Runs a conversion job. Input buffers and image pixel buffers are transferred. */
  convert(job: ConvertJob, onProgress?: ProgressFn): Promise<ConvertResult> {
    const transfer = new Set<ArrayBuffer>()
    for (const input of job.inputs) {
      if (input.buffer) transfer.add(input.buffer)
      for (const m of input.models ?? [])
        if (m.type === 'image' && m.data.buffer instanceof ArrayBuffer) transfer.add(m.data.buffer)
    }
    return this.submit(
      { type: 'convert', job },
      [...transfer],
      onProgress,
    ) as Promise<ConvertResult>
  }

  /** Number of tasks waiting or running. */
  get pending(): number {
    return this.queue.length + this.slots.filter((s) => s.task).length
  }

  terminate(): void {
    for (const s of this.slots) {
      s.worker.terminate()
      s.task?.reject(new Error('Worker pool terminated'))
    }
    for (const t of this.queue) t.reject(new Error('Worker pool terminated'))
    this.slots.length = 0
    this.queue.length = 0
  }

  private submit(
    task: WorkerTask,
    transfer: Transferable[],
    onProgress?: ProgressFn,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, task, transfer, onProgress, resolve, reject })
      this.pump()
    })
  }

  private pump(): void {
    while (this.queue.length > 0) {
      let slot = this.slots.find((s) => !s.task)
      if (!slot && this.slots.length < this.size) slot = this.spawn()
      if (!slot) return
      const pending = this.queue.shift()!
      slot.task = pending
      const msg: WorkerRequest = { ...pending.task, taskId: pending.id }
      slot.worker.postMessage(msg, pending.transfer)
    }
  }

  private spawn(): Slot {
    const slot: Slot = { worker: this.createWorker() }
    slot.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data
      const task = slot.task
      if (!task || task.id !== msg.taskId) return
      if (msg.type === 'progress') {
        task.onProgress?.(msg.progress, msg.stage)
        return
      }
      slot.task = undefined
      if (msg.type === 'result') task.resolve(msg.result)
      else task.reject(new Error(msg.message))
      this.pump()
    }
    slot.worker.onerror = (e: ErrorEvent) => {
      // A crashed worker (e.g. out of memory) is replaced; its task fails.
      e.preventDefault()
      const task = slot.task
      slot.worker.terminate()
      this.slots.splice(this.slots.indexOf(slot), 1)
      task?.reject(new Error(e.message || 'The worker crashed (possibly out of memory).'))
      this.pump()
    }
    this.slots.push(slot)
    return slot
  }
}
