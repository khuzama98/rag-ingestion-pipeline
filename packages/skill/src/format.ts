import type { QdrantResult } from './qdrant.js'

export interface RetrievalResult {
  text: string
  source: string
  score: number
  chunkIndex: number
  relatedConcepts: string[]
}

export function formatResults(
  qdrantResults: QdrantResult[],
  relatedConcepts: string[],
): RetrievalResult[] {
  return qdrantResults.map(r => ({
    text: typeof r.payload['text'] === 'string' ? r.payload['text'] : '',
    source: typeof r.payload['source'] === 'string' ? r.payload['source'] : '',
    score: r.score,
    chunkIndex: typeof r.payload['chunkIndex'] === 'number' ? r.payload['chunkIndex'] : 0,
    relatedConcepts,
  }))
}
