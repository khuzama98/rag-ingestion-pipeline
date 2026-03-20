import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('config — SEC-01 ingestion env validation', () => {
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

  it('exits with code 1 when OPENROUTER_API_KEY is missing', async () => {
    delete process.env['OPENROUTER_API_KEY']
    process.env['NEO4J_PASSWORD'] = 'password'
    await expect(import('./config.js')).rejects.toThrow('process.exit(1)')
  })

  it('exits with code 1 when NEO4J_PASSWORD is missing', async () => {
    process.env['OPENROUTER_API_KEY'] = 'key'
    delete process.env['NEO4J_PASSWORD']
    await expect(import('./config.js')).rejects.toThrow('process.exit(1)')
  })

  it('prints error message containing the missing var name', async () => {
    delete process.env['OPENROUTER_API_KEY']
    process.env['NEO4J_PASSWORD'] = 'password'
    try {
      await import('./config.js')
    } catch {
      // expected
    }
    const calls = (console.error as ReturnType<typeof vi.spyOn>).mock.calls.flat().join('\n')
    expect(calls).toContain('OPENROUTER_API_KEY')
  })

  it('exports typed env object when all required vars are present', async () => {
    process.env['OPENROUTER_API_KEY'] = 'test-key'
    process.env['NEO4J_PASSWORD'] = 'test-pass'
    const { env } = await import('./config.js')
    expect(env.OPENROUTER_API_KEY).toBe('test-key')
    expect(env.NEO4J_PASSWORD).toBe('test-pass')
    expect(typeof env.NEO4J_URI).toBe('string')
  })
})
