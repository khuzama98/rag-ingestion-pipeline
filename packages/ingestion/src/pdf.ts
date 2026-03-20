import fs from 'node:fs'
import pdfParse from 'pdf-parse/lib/pdf-parse.js'

export interface Chunk {
  text: string
  wordStart: number
  wordEnd: number
}

export async function extractTextFromPDF(
  filePath: string,
): Promise<{ text: string; pages: number }> {
  const buffer = await fs.promises.readFile(filePath)
  const data = await pdfParse(buffer)
  const text = data.text
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return { text, pages: data.numpages }
}

export function chunkText(
  text: string,
  chunkSize = 400,
  chunkOverlap = 50,
): Chunk[] {
  const words = text.split(/\s+/).filter(w => w.length > 0)
  const chunks: Chunk[] = []
  const step = chunkSize - chunkOverlap

  for (let i = 0; i < words.length; i += step) {
    const slice = words.slice(i, i + chunkSize)
    const chunk = slice.join(' ')
    if (chunk.trim().length > 50) {
      chunks.push({
        text: chunk,
        wordStart: i,
        wordEnd: Math.min(i + chunkSize, words.length),
      })
    }
  }
  return chunks
}
