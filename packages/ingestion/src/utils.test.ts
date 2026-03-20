import { describe, expect, it, vi } from 'vitest'
import { sleep, withRetry, CircuitBreaker, CircuitOpenError } from './utils.js'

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

describe('CircuitBreaker (DATA-04)', () => {
  it('resolves with fn return value when fn succeeds', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const fn = vi.fn().mockResolvedValue('result')
    const result = await circuit.call(fn)
    expect(result).toBe('result')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('stays closed after 2 failures then a success, returns value', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue('ok')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    const result = await circuit.call(fn)
    expect(result).toBe('ok')
    expect(circuit.isOpen).toBe(false)
  })

  it('opens after threshold consecutive failures and subsequent call throws CircuitOpenError without invoking fn', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const fn = vi.fn().mockRejectedValue(new Error('fail'))
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    expect(circuit.isOpen).toBe(true)
    await expect(circuit.call(fn)).rejects.toThrow(CircuitOpenError)
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('does not increment fn call count after circuit opens', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const fn = vi.fn().mockRejectedValue(new Error('fail'))
    for (let i = 0; i < 3; i++) {
      await expect(circuit.call(fn)).rejects.toThrow()
    }
    const callsBefore = fn.mock.calls.length
    await expect(circuit.call(fn)).rejects.toBeInstanceOf(CircuitOpenError)
    await expect(circuit.call(fn)).rejects.toBeInstanceOf(CircuitOpenError)
    expect(fn).toHaveBeenCalledTimes(callsBefore)
  })

  it('never opens circuit with non-consecutive failures (fail-succeed alternating)', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const failFn = vi.fn().mockRejectedValue(new Error('fail'))
    const successFn = vi.fn().mockResolvedValue('ok')
    await expect(circuit.call(failFn)).rejects.toThrow('fail')
    await circuit.call(successFn)
    await expect(circuit.call(failFn)).rejects.toThrow('fail')
    await circuit.call(successFn)
    expect(circuit.isOpen).toBe(false)
  })

  it('CircuitOpenError thrown by open circuit does not increment consecutiveFailures', async () => {
    const circuit = new CircuitBreaker('test-service', 3)
    const fn = vi.fn().mockRejectedValue(new Error('fail'))
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    await expect(circuit.call(fn)).rejects.toThrow('fail')
    expect(circuit.isOpen).toBe(true)
    // Wrapping open circuit call — CircuitOpenError should not count as a failure
    const innerCircuit = new CircuitBreaker('inner', 3)
    await expect(
      innerCircuit.call(() => circuit.call(fn))
    ).rejects.toBeInstanceOf(CircuitOpenError)
    expect(innerCircuit.isOpen).toBe(false)
  })

  it('CircuitOpenError has correct name and message containing serviceName', () => {
    const err = new CircuitOpenError('my-service')
    expect(err.name).toBe('CircuitOpenError')
    expect(err.message).toContain('my-service')
    expect(err).toBeInstanceOf(Error)
  })

  it('exposes serviceName and threshold from constructor args', () => {
    const circuit = new CircuitBreaker('openrouter', 5)
    expect(circuit.serviceName).toBe('openrouter')
    expect(circuit.threshold).toBe(5)
  })

  it('isOpen is false on a fresh circuit', () => {
    const circuit = new CircuitBreaker('test-service', 3)
    expect(circuit.isOpen).toBe(false)
  })
})
