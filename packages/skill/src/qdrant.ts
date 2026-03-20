import { QdrantClient } from '@qdrant/js-client-rest'
import type pino from 'pino'

export interface QdrantResult {
  id: string | number
  score: number
  payload: Record<string, unknown>
}

export async function searchQdrant(
  client: QdrantClient,
  collectionName: string,
  queryVector: number[],
  topK = 5,
  logger: pino.Logger,
): Promise<QdrantResult[]> {
  const results = await client.search(collectionName, {
    vector: queryVector,
    limit: topK,
    with_payload: true,
  })
  logger.info({ results: results.length, collectionName }, 'Qdrant search complete')
  return results.map(r => ({
    id: r.id,
    score: r.score,
    payload: (r.payload ?? {}) as Record<string, unknown>,
  }))
}
