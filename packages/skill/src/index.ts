import pino from 'pino'
import { QdrantClient } from '@qdrant/js-client-rest'
import { env } from './config.js'
import { generateQueryEmbedding } from './embedding.js'
import { searchQdrant } from './qdrant.js'
import { createDriver, getRelatedConcepts } from './neo4j.js'
import { formatResults } from './format.js'
import type { RetrievalResult } from './format.js'

export interface RunInput {
  query: string
}

export interface RunOutput {
  results: RetrievalResult[]
}

const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info' })

export async function run(input: RunInput): Promise<RunOutput> {
  const { query } = input
  const log = logger.child({ query: query.slice(0, 80) })

  const qdrantClient = new QdrantClient({ url: env.QDRANT_URL })
  const neo4jDriver = createDriver()

  try {
    const queryVector = await generateQueryEmbedding(query, env.OLLAMA_URL, 'nomic-embed-text', log)
    const qdrantResults = await searchQdrant(qdrantClient, env.COLLECTION_NAME, queryVector, 5, log)

    // Extract entity names from Qdrant payloads for graph traversal
    const entityNames = qdrantResults
      .flatMap(r => {
        const raw = r.payload['entities']
        return Array.isArray(raw) ? (raw as unknown[]).filter((e): e is string => typeof e === 'string') : []
      })

    const relatedConcepts = await getRelatedConcepts(neo4jDriver, entityNames, 1)
    const results = formatResults(qdrantResults, relatedConcepts)

    log.info({ results: results.length }, 'retrieval complete')
    return { results }
  } finally {
    await neo4jDriver.close()
  }
}
