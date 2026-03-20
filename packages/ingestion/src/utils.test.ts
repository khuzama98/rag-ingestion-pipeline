import { describe, it } from 'vitest'

// utils.ts will export: sleep(ms: number): Promise<void>
//                        withRetry<T>(fn: () => Promise<T>, retries: number, delayMs: number): Promise<T>

describe('sleep', () => {
  it.todo('sleep(50) resolves within 100ms')

  it.todo('sleep(0) resolves immediately')
})

describe('withRetry', () => {
  it.todo('returns value on first success without retrying')

  it.todo('retries on failure and returns value on second attempt')

  it.todo('throws after exhausting all retries')

  it.todo('calls the function (retries + 1) times on total failure')
})
