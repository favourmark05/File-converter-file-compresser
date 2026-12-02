import { describe, expect, it } from 'vitest'
import { WorkerPool } from '@/utils/workerPool'
import {
  DEFAULT_OPTIONS,
  type ProcessResult,
  type WorkerRequest,
  type WorkerResponse,
} from '@/types'

type ProcessRequest = Extract<WorkerRequest, { type: 'process' }>

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  received: { msg: ProcessRequest; transfer: Transferable[] }[] = []
  terminated = false
  constructor() {
    FakeWorker.instances.push(this)
  }
  postMessage(msg: WorkerRequest, transfer: Transferable[]) {
    if (msg.type === 'process') this.received.push({ msg, transfer })
  }
  terminate() {
    this.terminated = true
  }
  reply(msg: WorkerResponse) {
    this.onmessage?.({ data: msg } as MessageEvent<WorkerResponse>)
  }
}

const result = (): ProcessResult => ({
  status: 'no-gain',
  detected: { kind: 'generic', mime: 'x', label: 'x' },
  originalSize: 1,
  mode: 'lossless',
  durationMs: 0,
})

describe('WorkerPool', () => {
  it('limits concurrency to its size, queues the rest, and transfers buffers', async () => {
    FakeWorker.instances = []
    const pool = new WorkerPool(() => new FakeWorker() as unknown as Worker, 2)
    const tasks = [1, 2, 3].map((i) =>
      pool.run({ name: `f${i}`, buffer: new ArrayBuffer(i), options: DEFAULT_OPTIONS }),
    )
    expect(FakeWorker.instances).toHaveLength(2)
    expect(pool.pending).toBe(3)
    const [w1, w2] = FakeWorker.instances as [FakeWorker, FakeWorker]
    expect(w1.received[0]!.transfer[0]).toBe(w1.received[0]!.msg.buffer)

    const progress: number[] = []
    void progress
    w1.reply({ type: 'result', taskId: w1.received[0]!.msg.taskId, result: result() })
    await expect(tasks[0]).resolves.toMatchObject({ status: 'no-gain' })
    // Third task went to the now-idle first worker.
    expect(w1.received).toHaveLength(2)
    expect(w1.received[1]!.msg.name).toBe('f3')

    w2.reply({ type: 'error', taskId: w2.received[0]!.msg.taskId, message: 'nope' })
    await expect(tasks[1]).rejects.toThrow('nope')
    w1.reply({ type: 'result', taskId: w1.received[1]!.msg.taskId, result: result() })
    await expect(tasks[2]).resolves.toBeDefined()
    expect(pool.pending).toBe(0)
  })

  it('replaces a crashed worker and fails only its task', async () => {
    FakeWorker.instances = []
    const pool = new WorkerPool(() => new FakeWorker() as unknown as Worker, 1)
    const a = pool.run({ name: 'a', buffer: new ArrayBuffer(1), options: DEFAULT_OPTIONS })
    const b = pool.run({ name: 'b', buffer: new ArrayBuffer(1), options: DEFAULT_OPTIONS })
    const w = FakeWorker.instances[0]!
    w.onerror?.({ message: 'out of memory', preventDefault() {} } as ErrorEvent)
    await expect(a).rejects.toThrow('out of memory')
    expect(w.terminated).toBe(true)
    const w2 = FakeWorker.instances[1]!
    expect(w2.received[0]!.msg.name).toBe('b')
    w2.reply({ type: 'result', taskId: w2.received[0]!.msg.taskId, result: result() })
    await expect(b).resolves.toBeDefined()
  })

  it('forwards progress', async () => {
    FakeWorker.instances = []
    const pool = new WorkerPool(() => new FakeWorker() as unknown as Worker, 1)
    const seen: string[] = []
    const t = pool.run({
      name: 'a',
      buffer: new ArrayBuffer(1),
      options: DEFAULT_OPTIONS,
      onProgress: (p, s) => seen.push(`${p}:${s}`),
    })
    const w = FakeWorker.instances[0]!
    const id = w.received[0]!.msg.taskId
    w.reply({ type: 'progress', taskId: id, progress: 0.5, stage: 'Half' })
    w.reply({ type: 'result', taskId: id, result: result() })
    await t
    expect(seen).toEqual(['0.5:Half'])
  })
})
