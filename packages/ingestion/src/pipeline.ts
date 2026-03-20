import path from 'node:path'
import pino from 'pino'
import { QdrantClient } from '@qdrant/js-client-rest'
import { env } from './config.js'
import { checkPdfFolder } from './preflight.js'
import { createDriver, setupNeo4j, createDocumentNode, saveToNeo4j } from './neo4j.js'
import { setupQdrant, saveChunksToQdrant } from './qdrant.js'
import { extractTextFromPDF, chunkText } from './pdf.js'
import { extractEntities } from './extraction.js'
import { sleep } from './utils.js'

const CHUNK_SIZE = 400
const CHUNK_OVERLAP = 50
const EMBEDDING_DIMS = 768
const CHAT_MODEL = 'openrouter/free'
const DELAY_BETWEEN_ENTITY_CHUNKS_MS = 300

export const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info' })

export async function processPDF(
  filePath: string,
  qdrantClient: QdrantClient,
  neo4jDriver: ReturnType<typeof createDriver>,
): Promise<void> {
  const fileName = path.basename(filePath)
  const log = logger.child({ fileName })

  const { text, pages } = await extractTextFromPDF(filePath)
  log.info({ pages, chars: text.length }, 'PDF extracted')

  await createDocumentNode(neo4jDriver, fileName, pages)

  const chunks = chunkText(text, CHUNK_SIZE, CHUNK_OVERLAP)
  log.info({ chunks: chunks.length }, 'text chunked')

  const chunkIds = await saveChunksToQdrant(
    chunks, fileName, qdrantClient, env.COLLECTION_NAME,
    env.OLLAMA_URL, 20, 100, log,
  )

  log.info({ chunks: chunks.length }, 'extracting entities for Neo4j')
  let totalEntities = 0
  let totalRelationships = 0

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    const chunkId = chunkIds[i]
    if (chunk == null || chunkId == null) continue

    const { entities, relationships } = await extractEntities(
      chunk.text, chunkId, env.OPENROUTER_API_KEY, CHAT_MODEL, log,
    )
    await saveToNeo4j(neo4jDriver, entities, relationships, fileName, chunkId, i)
    totalEntities += entities.length
    totalRelationships += relationships.length
    await sleep(DELAY_BETWEEN_ENTITY_CHUNKS_MS)
  }

  log.info({ totalEntities, totalRelationships }, 'PDF complete')
}

export async function main(): Promise<void> {
  logger.info({
    qdrantUrl: env.QDRANT_URL,
    neo4jUri: env.NEO4J_URI,
    pdfFolder: env.PDF_FOLDER,
  }, 'RAG Ingestion Pipeline starting')

  // Verify Ollama is reachable before doing any work
  try {
    const res = await fetch(`${env.OLLAMA_URL}/api/tags`)
    if (!res.ok) throw new Error(`Ollama health check failed: ${res.status}`)
    logger.info('Ollama is running')
  } catch (err) {
    logger.error({ err }, 'Ollama is not running — run: ollama serve')
    process.exit(1)
  }

  const pdfFiles = checkPdfFolder(env.PDF_FOLDER)
  logger.info({ count: pdfFiles.length }, 'PDF files found')

  const qdrantClient = new QdrantClient({ url: env.QDRANT_URL })
  const neo4jDriver = createDriver()

  try {
    await setupQdrant(qdrantClient, env.COLLECTION_NAME, EMBEDDING_DIMS, logger)
    await setupNeo4j(neo4jDriver, logger)

    let processed = 0
    let failed = 0

    for (const filePath of pdfFiles) {
      try {
        await processPDF(filePath, qdrantClient, neo4jDriver)
        processed++
      } catch (err) {
        failed++
        logger.error({ err, filePath }, 'PDF processing failed')
      }
    }

    logger.info({ processed, failed }, 'ingestion complete')
  } finally {
    await neo4jDriver.close()
  }
}

// ESM main guard — only runs when executed directly
const isMain = process.argv[1] === new URL(import.meta.url).pathname
if (isMain) {
  main().catch((err: unknown) => {
    logger.error({ err }, 'fatal error')
    process.exit(1)
  })
}
