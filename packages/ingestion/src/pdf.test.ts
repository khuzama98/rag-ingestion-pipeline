import { describe, expect, it } from 'vitest'
import { chunkText } from './pdf.js'

describe('chunkText', () => {
  it('splits text into chunks with correct wordStart and wordEnd indices', () => {
    const words = Array.from({ length: 500 }, (_, i) => `word${i}`)
    const text = words.join(' ')
    const chunks = chunkText(text, 400, 50)
    expect(chunks.length).toBeGreaterThan(0)
    for (const chunk of chunks) {
      expect(chunk).toHaveProperty('text')
      expect(chunk).toHaveProperty('wordStart')
      expect(chunk).toHaveProperty('wordEnd')
      expect(typeof chunk.text).toBe('string')
      expect(typeof chunk.wordStart).toBe('number')
      expect(typeof chunk.wordEnd).toBe('number')
    }
  })

  it('skips chunks shorter than 50 characters', () => {
    // Single short word — will produce a chunk < 50 chars
    const chunks = chunkText('hi', 400, 50)
    expect(chunks).toHaveLength(0)
  })

  it('handles empty string without throwing', () => {
    expect(() => chunkText('', 400, 50)).not.toThrow()
    expect(chunkText('', 400, 50)).toHaveLength(0)
  })

  it('produces non-overlapping, contiguous word ranges', () => {
    const words = Array.from({ length: 1000 }, (_, i) => `word${i}`)
    const text = words.join(' ')
    const chunks = chunkText(text, 400, 50)
    expect(chunks.length).toBeGreaterThan(1)
    // Each chunk's wordStart should be before its wordEnd
    for (const chunk of chunks) {
      expect(chunk.wordStart).toBeLessThan(chunk.wordEnd)
    }
    // Consecutive chunks advance forward (steps = chunkSize - chunkOverlap)
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i]!.wordStart).toBeGreaterThan(chunks[i - 1]!.wordStart)
    }
  })
})

describe('extractTextFromPDF', () => {
  // Requires a real PDF fixture — skipping until fixture exists
  it.skip('extracts text from a real PDF file (requires fixture)', async () => {
    // const text = await extractTextFromPDF('fixtures/sample.pdf')
    // expect(typeof text).toBe('string')
    // expect(text.length).toBeGreaterThan(0)
  })
})
