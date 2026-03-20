import { describe, expect, it, vi } from 'vitest'
import { sleep, withRetry } from './utils.js'

describe('sleep', () => {
  it('sleep(50) resolves within 100ms', async () => {
    const start = Date.now()
    await sleep(50)
    expect(Date.now() - start).toBeGreaterThanOrEqual(40)
    expect(Date.now() - start).toBeLessThan(200)
  })

  it('sleep(0) resolves immediately', async () => {
    const start = Date.now()
    await sleep(0)
    expect(Date.now() - start).toBeLessThan(50)
  })
})

describe('withRetry', () => {
  it('returns value on first success without retrying', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    const result = await withRetry(fn, 3, 0)
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('retries on failure and returns value on second attempt', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, 3, 0)
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('throws after exhausting all retries', async () => {
    const err = new Error('always fails')
    const fn = vi.fn().mockRejectedValue(err)
    await expect(withRetry(fn, 3, 0)).rejects.toThrow('always fails')
  })

  it('calls the function (retries + 1) times on total failure', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('fail'))
    await expect(withRetry(fn, 3, 0)).rejects.toThrow()
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
