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
