import { QdrantClient } from '@qdrant/js-client-rest'
import type pino from 'pino'
import { generateEmbedding } from './embedding.js'
import { sleep, withRetry } from './utils.js'
import type { Chunk } from './pdf.js'

export async function setupQdrant(
  client: QdrantClient,
  collectionName: string,
  embeddingDims: number,
  logger: pino.Logger,
): Promise<void> {
  const collections = await withRetry(() => client.getCollections())
  const exists = collections.collections.some(c => c.name === collectionName)
  if (!exists) {
    await client.createCollection(collectionName, {
      vectors: { size: embeddingDims, distance: 'Cosine' },
    })
    logger.info({ collectionName }, 'Qdrant collection created')
  } else {
    logger.info({ collectionName }, 'Qdrant collection already exists')
  }
}

export async function saveChunksToQdrant(
  chunks: Chunk[],
  fileName: string,
  client: QdrantClient,
  collectionName: string,
  ollamaUrl: string,
  batchSize = 20,
  delayMs = 100,
  logger: pino.Logger,
): Promise<string[]> {
  // TS-06: use crypto.randomUUID() — NOT Math.floor(Math.random() * 1e15)
  const chunkIds = chunks.map(() => crypto.randomUUID())
  let batch: Array<{ id: string; vector: number[]; payload: Record<string, unknown> }> = []
  let saved = 0

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    if (chunk == null) continue
    const embedding = await generateEmbedding(chunk.text, ollamaUrl, 'nomic-embed-text', logger)
    const id = chunkIds[i]
    if (id == null) continue

    batch.push({
      id,
      vector: embedding,
      payload: {
        text: chunk.text,
        source: fileName,
        chunkIndex: i,
        wordStart: chunk.wordStart,
        wordEnd: chunk.wordEnd,
        ingestedAt: new Date().toISOString(),
      },
    })

    if (batch.length >= batchSize || i === chunks.length - 1) {
      await withRetry(() => client.upsert(collectionName, { wait: true, points: batch }))
      saved += batch.length
      batch = []
    }

    await sleep(delayMs)
  }

  logger.info({ saved, fileName }, 'chunks saved to Qdrant')
  return chunkIds
}
