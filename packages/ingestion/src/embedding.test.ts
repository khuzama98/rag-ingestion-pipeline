import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// embedding.ts will export: generateEmbedding(text: string, ollamaUrl: string): Promise<number[]>
// It calls fetch internally: POST {ollamaUrl}/api/embeddings with { model, prompt: text }

describe('generateEmbedding', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it.todo('calls Ollama fetch endpoint with correct body containing model and prompt fields')

  it.todo('returns an array of numbers on a successful response')

  it.todo('throws on a non-ok HTTP response (e.g. 500)')

  it.todo('throws on network error (fetch rejects)')

  it('mock fetch infrastructure is wired correctly', () => {
    // Sanity-check: stubbing fetch works before implementation exists
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ embedding: [0.1, 0.2, 0.3] }),
    })
    expect(typeof mockFetch).toBe('function')
  })
})
