import { describe, expect, it, vi } from 'vitest'
import { withSession } from './neo4j.js'

describe('withSession — SEC-02 session close guarantee', () => {
  function makeMockDriver() {
    const session = {
      close: vi.fn().mockResolvedValue(undefined),
      run: vi.fn(),
    }
    const driver = {
      session: vi.fn().mockReturnValue(session),
    }
    return { driver, session }
  }

  it('calls session.close() after callback succeeds', async () => {
    const { driver, session } = makeMockDriver()
    await withSession(driver as never, async () => 'result')
    expect(session.close).toHaveBeenCalledOnce()
  })

  it('calls session.close() even when callback throws', async () => {
    const { driver, session } = makeMockDriver()
    await expect(
      withSession(driver as never, async () => { throw new Error('boom') })
    ).rejects.toThrow('boom')
    expect(session.close).toHaveBeenCalledOnce()
  })

  it('re-throws the error from callback', async () => {
    const { driver } = makeMockDriver()
    await expect(
      withSession(driver as never, async () => { throw new Error('upstream failure') })
    ).rejects.toThrow('upstream failure')
  })
})
