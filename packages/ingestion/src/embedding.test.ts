import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateEmbedding } from './embedding.js'
import pino from 'pino'

describe('generateEmbedding', () => {
  const mockFetch = vi.fn()
  const logger = pino({ level: 'silent' })

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('calls Ollama fetch endpoint with correct body containing model and prompt fields', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
    })
    await generateEmbedding('hello world', 'http://localhost:11434', 'nomic-embed-text', logger)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://localhost:11434/api/embeddings')
    const body = JSON.parse(opts.body as string) as { model: string; prompt: string }
    expect(body.model).toBe('nomic-embed-text')
    expect(body.prompt).toBe('hello world')
  })

  it('returns an array of numbers on a successful response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
    })
    const result = await generateEmbedding('test', 'http://localhost:11434', 'nomic-embed-text', logger)
    expect(Array.isArray(result)).toBe(true)
    expect(result).toEqual([0.1, 0.2, 0.3])
  })

  it('throws on a non-ok HTTP response (e.g. 500)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    })
    await expect(
      generateEmbedding('test', 'http://localhost:11434', 'nomic-embed-text', logger),
    ).rejects.toThrow('Ollama error: 500')
  })

  it('throws on network error (fetch rejects)', async () => {
    mockFetch.mockRejectedValue(new Error('network failure'))
    await expect(
      generateEmbedding('test', 'http://localhost:11434', 'nomic-embed-text', logger),
    ).rejects.toThrow('network failure')
  })

  it('mock fetch infrastructure is wired correctly', () => {
    // Sanity-check: stubbing fetch works before implementation exists
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
    })
    expect(typeof mockFetch).toBe('function')
  })
})
