import { describe, expect, it, vi } from 'vitest'

// extraction.ts will export:
//   extractEntities(text: string, chunkId: string, logger: Logger): Promise<{ entities: Entity[], relationships: Relationship[] }>
// TS-07: on JSON parse failure, logger.warn({ chunkId, raw }) — does NOT throw; returns empty arrays
// TS-06: chunkId is always a UUID v4 string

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
  it.todo('returns parsed entities and relationships on valid JSON LLM response')

  it.todo('returns { entities: [], relationships: [] } on JSON parse failure (TS-07)')

  it.todo(
    'calls logger.warn with { chunkId, raw } fields on JSON parse failure (TS-07)',
  )

  it.todo('does NOT throw when LLM returns malformed JSON (TS-07)')

  it.todo('calls the LLM API fetch with correct request body')

  it.todo('passes chunkId as a UUID v4 string (TS-06)')
})
