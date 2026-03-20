export const sleep = (ms: number): Promise<void> =>
  new Promise(r => setTimeout(r, ms))

export async function withRetry<T>(
  fn: () => Promise<T>,
  retries = 3,
  delay = 1000,
): Promise<T> {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn()
    } catch (err) {
      if (i === retries - 1) throw err
      await sleep(delay * (i + 1))
    }
  }
  // TypeScript strict: unreachable but required
  throw new Error('withRetry: exhausted')
}

export class CircuitOpenError extends Error {
  constructor(serviceName: string) {
    super(`Circuit open for service "${serviceName}" — skipping`)
    this.name = 'CircuitOpenError'
  }
}

export class CircuitBreaker {
  private consecutiveFailures = 0
  private _isOpen = false

  constructor(
    public readonly serviceName: string,
    public readonly threshold: number,
  ) {}

  get isOpen(): boolean { return this._isOpen }

  async call<T>(fn: () => Promise<T>): Promise<T> {
    if (this._isOpen) {
      throw new CircuitOpenError(this.serviceName)
    }
    try {
      const result = await fn()
      this.consecutiveFailures = 0
      return result
    } catch (err) {
      if (err instanceof CircuitOpenError) throw err  // do not count circuit errors
      this.consecutiveFailures++
      if (this.consecutiveFailures >= this.threshold) {
        this._isOpen = true
      }
      throw err
    }
  }
}
