import { describe, it } from 'vitest'

// pdf.ts will export: extractTextFromPDF(filePath: string): Promise<string>
//                      chunkText(text: string, maxWords: number): Array<{ text: string, wordStart: number, wordEnd: number }>

describe('chunkText', () => {
  it.todo('splits text into chunks with correct wordStart and wordEnd indices')

  it.todo('skips chunks shorter than 50 characters')

  it.todo('handles empty string without throwing')

  it.todo('produces non-overlapping, contiguous word ranges')
})

describe('extractTextFromPDF', () => {
  // Requires a real PDF fixture — skipping until fixture exists
  it.skip('extracts text from a real PDF file (requires fixture)', async () => {
    // const text = await extractTextFromPDF('fixtures/sample.pdf')
    // expect(typeof text).toBe('string')
    // expect(text.length).toBeGreaterThan(0)
  })
})
