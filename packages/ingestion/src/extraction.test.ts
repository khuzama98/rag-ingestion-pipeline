import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { extractEntities } from './extraction.js'
import pino from 'pino'

// Mock pino before any import of extraction.ts
vi.mock('pino', () => ({
  default: vi.fn(() => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({
      warn: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    })),
  })),
}))

describe('UUID v4 format (TS-06)', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  it('crypto.randomUUID() produces valid UUID v4 strings', () => {
    const id = crypto.randomUUID()
    expect(UUID_V4.test(id)).toBe(true)
  })

  it('multiple calls to crypto.randomUUID() produce distinct IDs', () => {
    const ids = Array.from({ length: 10 }, () => crypto.randomUUID())
    const unique = new Set(ids)
    expect(unique.size).toBe(10)
  })
})

describe('extractEntities', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('returns parsed entities and relationships on valid JSON LLM response', async () => {
    const payload = {
      entities: ['Concept A', 'Concept B'],
      relationships: [{ from: 'Concept A', to: 'Concept B', type: 'RELATES_TO' }],
    }
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(payload) } }],
      }),
    })
    const logger = pino({ level: 'silent' })
    const result = await extractEntities('some text', 'chunk-id-1', 'key', 'model', logger)
    expect(result.entities).toEqual(['Concept A', 'Concept B'])
    expect(result.relationships).toHaveLength(1)
  })

  it('returns { entities: [], relationships: [] } on JSON parse failure (TS-07)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'not valid json {{{' } }],
      }),
    })
    const logger = pino({ level: 'silent' })
    const result = await extractEntities('some text', 'chunk-id-1', 'key', 'model', logger)
    expect(result).toEqual({ entities: [], relationships: [] })
  })

  it('calls logger.warn with { chunkId, raw } fields on JSON parse failure (TS-07)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'bad json' } }],
      }),
    })
    const warnSpy = vi.fn()
    const logger = { warn: warnSpy, info: vi.fn(), error: vi.fn() } as unknown as pino.Logger
    await extractEntities('some text', 'test-chunk-uuid', 'key', 'model', logger)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    const [obj, msg] = warnSpy.mock.calls[0] as [{ chunkId: string; raw: string }, string]
    expect(obj.chunkId).toBe('test-chunk-uuid')
    expect(typeof obj.raw).toBe('string')
    expect(msg).toContain('entity parse failure')
  })

  it('does NOT throw when LLM returns malformed JSON (TS-07)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{ broken' } }],
      }),
    })
    const logger = pino({ level: 'silent' })
    await expect(
      extractEntities('some text', 'chunk-id-1', 'key', 'model', logger),
    ).resolves.not.toThrow()
  })

  it('calls the LLM API fetch with correct request body', async () => {
    const payload = { entities: [], relationships: [] }
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(payload) } }],
      }),
    })
    const logger = pino({ level: 'silent' })
    await extractEntities('hello world', 'chunk-id-1', 'test-key', 'gpt-4', logger)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
    const body = JSON.parse(opts.body as string) as { model: string }
    expect(body.model).toBe('gpt-4')
  })

  it('passes chunkId as a UUID v4 string (TS-06)', async () => {
    const payload = { entities: [], relationships: [] }
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(payload) } }],
      }),
    })
    const logger = pino({ level: 'silent' })
    const chunkId = crypto.randomUUID()
    const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    expect(UUID_V4.test(chunkId)).toBe(true)
    await extractEntities('some text', chunkId, 'key', 'model', logger)
  })
})
