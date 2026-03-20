import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('config — SEC-01 skill env validation', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    process.env = { ...originalEnv }
    vi.spyOn(process, 'exit').mockImplementation((_code) => {
      throw new Error(`process.exit(${_code})`)
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it('exits with code 1 when NEO4J_PASSWORD is missing', async () => {
    delete process.env['NEO4J_PASSWORD']
    await expect(import('./config.js')).rejects.toThrow('process.exit(1)')
  })

  it('exports typed env object when all required vars are present', async () => {
    process.env['NEO4J_PASSWORD'] = 'test-pass'
    const { env } = await import('./config.js')
    expect(env.NEO4J_PASSWORD).toBe('test-pass')
    expect(typeof env.NEO4J_URI).toBe('string')
  })
})
