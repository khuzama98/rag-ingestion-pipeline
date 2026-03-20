import type pino from 'pino'
import { withRetry } from './utils.js'

export async function generateEmbedding(
  text: string,
  ollamaUrl: string,
  model = 'nomic-embed-text',
  logger: pino.Logger,
): Promise<number[]> {
  return withRetry(async () => {
    const response = await fetch(`${ollamaUrl}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: text.slice(0, 4000) }),
    })
    if (!response.ok) {
      throw new Error(`Ollama error: ${response.status} ${await response.text()}`)
    }
    const data = (await response.json()) as { embedding: number[] }
    logger.info({ model, textLength: text.length }, 'embedding generated')
    return data.embedding
  })
}
