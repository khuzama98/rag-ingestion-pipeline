const fs = require('fs')
const path = require('path')
const pdfParse = require('pdf-parse')
const { QdrantClient } = require('@qdrant/js-client-rest')
const neo4j = require('neo4j-driver')
require('dotenv/config')

// ─── Config ───────────────────────────────────────────────────────────────────

const CONFIG = {
  qdrantUrl:          process.env.QDRANT_URL          || 'http://localhost:6333',
  collectionName:     process.env.COLLECTION_NAME     || 'school-pdfs',

  neo4jUri:           process.env.NEO4J_URI            || 'bolt://localhost:7687',
  neo4jUser:          process.env.NEO4J_USER           || 'neo4j',
  neo4jPassword:      process.env.NEO4J_PASSWORD       || 'yourpassword123',

  ollamaUrl:          process.env.OLLAMA_URL           || 'http://localhost:11434',
  embeddingModel:     'nomic-embed-text',
  embeddingDims:      768,

  openrouterKey:      process.env.OPENROUTER_API_KEY,
  chatModel:          'openrouter/free',

  chunkSize:          400,
  chunkOverlap:       50,
  delayBetweenChunks: 100,
  batchSize:          20,

  pdfFolder:          process.env.PDF_FOLDER           || './pdfs',
}

// ─── Clients ──────────────────────────────────────────────────────────────────

const qdrant = new QdrantClient({ url: CONFIG.qdrantUrl })

const neo4jDriver = neo4j.driver(
  CONFIG.neo4jUri,
  neo4j.auth.basic(CONFIG.neo4jUser, CONFIG.neo4jPassword)
)

// ─── Helpers ──────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function withRetry(fn, retries = 3, delay = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn()
    } catch (err) {
      if (i === retries - 1) throw err
      console.warn(`    ⚠️  Retry ${i + 1}/${retries}: ${err.message}`)
      await sleep(delay * (i + 1))
    }
  }
}

// ─── Embeddings via Ollama ────────────────────────────────────────────────────

async function generateEmbedding(text) {
  return withRetry(async () => {
    const response = await fetch(`${CONFIG.ollamaUrl}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: CONFIG.embeddingModel,
        prompt: text.slice(0, 4000)
      })
    })

    if (!response.ok) {
      throw new Error(`Ollama error: ${response.status} ${await response.text()}`)
    }

    const data = await response.json()
    return data.embedding
  })
}

// ─── Entity extraction via OpenRouter ────────────────────────────────────────

async function extractEntities(text) {
  return withRetry(async () => {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CONFIG.openrouterKey}`,
        'HTTP-Referer': 'http://localhost',
        'X-Title': 'RAG Ingestion Pipeline'
      },
      body: JSON.stringify({
        model: CONFIG.chatModel,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: `Extract key concepts and relationships from the text.
Return ONLY valid JSON, no markdown, no explanation.
Format:
{
  "entities": ["Concept1", "Concept2"],
  "relationships": [
    { "from": "Concept1", "to": "Concept2", "type": "RELATES_TO" }
  ]
}
Relationship types: RELATES_TO, DEFINES, LEADS_TO, PART_OF, DEPENDS_ON, CAUSES, INVOLVES.
Keep entity names short (2-4 words). Extract 3-8 entities.`
          },
          {
            role: 'user',
            content: text.slice(0, 1500)
          }
        ]
      })
    })

    if (!response.ok) {
      throw new Error(`OpenRouter error: ${response.status} ${await response.text()}`)
    }

    const data = await response.json()
    const content = data.choices[0].message.content.trim()
    const cleaned = content.replace(/^```json\n?/, '').replace(/\n?```$/, '').trim()

    try {
      return JSON.parse(cleaned)
    } catch {
      return { entities: [], relationships: [] }
    }
  })
}

// ─── Qdrant setup ─────────────────────────────────────────────────────────────

async function setupQdrant() {
  console.log('\n🔧 Setting up Qdrant...')
  const collections = await withRetry(() => qdrant.getCollections())
  const exists = collections.collections.some(c => c.name === CONFIG.collectionName)

  if (!exists) {
    await qdrant.createCollection(CONFIG.collectionName, {
      vectors: { size: CONFIG.embeddingDims, distance: 'Cosine' }
    })
    console.log(`  ✅ Created collection: "${CONFIG.collectionName}"`)
  } else {
    console.log(`  ✅ Collection "${CONFIG.collectionName}" already exists`)
  }
}

// ─── Neo4j setup ──────────────────────────────────────────────────────────────

async function setupNeo4j() {
  console.log('\n🔧 Setting up Neo4j...')
  const session = neo4jDriver.session()
  try {
    await session.run(`CREATE INDEX concept_name IF NOT EXISTS FOR (c:Concept) ON (c.name)`)
    await session.run(`CREATE INDEX document_name IF NOT EXISTS FOR (d:Document) ON (d.name)`)
    await session.run(`CREATE INDEX chunk_qdrant_id IF NOT EXISTS FOR (ch:Chunk) ON (ch.qdrantId)`)
    console.log('  ✅ Neo4j indexes ready')
  } catch {
    console.log('  ✅ Neo4j connected')
  } finally {
    await session.close()
  }
}

// ─── PDF extraction ───────────────────────────────────────────────────────────

async function extractTextFromPDF(filePath) {
  const buffer = fs.readFileSync(filePath)
  const data = await pdfParse(buffer)
  const text = data.text
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return { text, pages: data.numpages }
}

// ─── Chunking ─────────────────────────────────────────────────────────────────

function chunkText(text) {
  const words = text.split(/\s+/)
  const chunks = []
  const step = CONFIG.chunkSize - CONFIG.chunkOverlap

  for (let i = 0; i < words.length; i += step) {
    const chunk = words.slice(i, i + CONFIG.chunkSize).join(' ')
    if (chunk.trim().length > 50) {
      chunks.push({
        text: chunk,
        wordStart: i,
        wordEnd: Math.min(i + CONFIG.chunkSize, words.length)
      })
    }
  }
  return chunks
}

// ─── Save chunks to Qdrant ────────────────────────────────────────────────────

async function saveChunksToQdrant(chunks, fileName) {
  console.log(`\n  📦 Embedding ${chunks.length} chunks via Ollama...`)
  const chunkIds = chunks.map(() => Math.floor(Math.random() * 1e15))
  let batch = []
  let saved = 0

  for (let i = 0; i < chunks.length; i++) {
    process.stdout.write(`\r    chunk ${i + 1}/${chunks.length}`)
    const embedding = await generateEmbedding(chunks[i].text)

    batch.push({
      id: chunkIds[i],
      vector: embedding,
      payload: {
        text: chunks[i].text,
        source: fileName,
        chunkIndex: i,
        wordStart: chunks[i].wordStart,
        wordEnd: chunks[i].wordEnd,
        ingestedAt: new Date().toISOString()
      }
    })

    if (batch.length >= CONFIG.batchSize || i === chunks.length - 1) {
      await withRetry(() =>
        qdrant.upsert(CONFIG.collectionName, { wait: true, points: batch })
      )
      saved += batch.length
      batch = []
    }

    await sleep(CONFIG.delayBetweenChunks)
  }

  process.stdout.write('\n')
  console.log(`    ✅ Saved ${saved} chunks to Qdrant`)
  return chunkIds
}

// ─── Neo4j: Document node ─────────────────────────────────────────────────────

async function createDocumentNode(fileName, pages) {
  const session = neo4jDriver.session()
  try {
    await session.run(
      `MERGE (d:Document {name: $fileName})
       SET d.pages = $pages, d.ingestedAt = $ingestedAt`,
      { fileName, pages, ingestedAt: new Date().toISOString() }
    )
  } finally {
    await session.close()
  }
}

// ─── Save entities to Neo4j ───────────────────────────────────────────────────

async function saveToNeo4j(entities, relationships, fileName, qdrantId, chunkIndex) {
  const session = neo4jDriver.session()
  try {
    // Create Chunk node linked to its Document
    await session.run(
      `MERGE (d:Document {name: $fileName})
       MERGE (ch:Chunk {qdrantId: $qdrantId})
       SET ch.chunkIndex = $chunkIndex, ch.source = $fileName
       MERGE (d)-[:HAS_CHUNK]->(ch)`,
      { fileName, qdrantId, chunkIndex }
    )

    if (entities.length > 0) {
      // Create Concept nodes and link them to the Chunk
      await session.run(
        `UNWIND $entities AS name
         MERGE (c:Concept {name: name})
         WITH c
         MATCH (ch:Chunk {qdrantId: $qdrantId})
         MERGE (ch)-[:EXTRACTED_ENTITY]->(c)`,
        { entities, qdrantId }
      )
    }

    for (const rel of relationships) {
      if (!rel.from || !rel.to || !rel.type) continue
      const relType = rel.type.replace(/[^A-Z_]/g, '').toUpperCase() || 'RELATES_TO'
      await session.run(
        `MERGE (a:Concept {name: $from})
         MERGE (b:Concept {name: $to})
         MERGE (a)-[:${relType} {source: $source}]->(b)`,
        { from: rel.from, to: rel.to, source: fileName }
      )
    }
  } finally {
    await session.close()
  }
}

// ─── Process one PDF ──────────────────────────────────────────────────────────

async function processPDF(filePath) {
  const fileName = path.basename(filePath)
  console.log(`\n${'─'.repeat(55)}\n📄 ${fileName}\n${'─'.repeat(55)}`)

  const { text, pages } = await extractTextFromPDF(filePath)
  console.log(`  📖 Pages: ${pages} | Characters: ${text.length.toLocaleString()}`)

  await createDocumentNode(fileName, pages)

  const chunks = chunkText(text)
  console.log(`  ✂️  Chunks: ${chunks.length} (size: ${CONFIG.chunkSize} words, overlap: ${CONFIG.chunkOverlap})`)

  const chunkIds = await saveChunksToQdrant(chunks, fileName)

  console.log(`\n  🕸️  Extracting entities for Neo4j...`)
  let totalEntities = 0
  let totalRelationships = 0

  for (let i = 0; i < chunks.length; i++) {
    process.stdout.write(`\r    chunk ${i + 1}/${chunks.length}`)
    const { entities, relationships } = await extractEntities(chunks[i].text)
    await saveToNeo4j(entities, relationships, fileName, chunkIds[i], i)
    totalEntities += entities.length
    totalRelationships += relationships.length
    await sleep(300)
  }

  process.stdout.write('\n')
  console.log(`    ✅ ~${totalEntities} entities, ~${totalRelationships} relationships`)
  console.log(`  ✅ Done: ${fileName}`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('═'.repeat(55))
  console.log('  🚀 RAG Ingestion Pipeline')
  console.log('  📡 Embeddings: Ollama (local) | Chat: OpenRouter')
  console.log('═'.repeat(55))
  console.log(`  Qdrant:  ${CONFIG.qdrantUrl}`)
  console.log(`  Neo4j:   ${CONFIG.neo4jUri}`)
  console.log(`  Folder:  ${CONFIG.pdfFolder}`)

  if (!CONFIG.openrouterKey) {
    console.error('\n❌ OPENROUTER_API_KEY not set in .env')
    process.exit(1)
  }

  if (!fs.existsSync(CONFIG.pdfFolder)) {
    console.error(`\n❌ PDF folder not found: ${CONFIG.pdfFolder}`)
    process.exit(1)
  }

  // verify Ollama is running
  try {
    const res = await fetch(`${CONFIG.ollamaUrl}/api/tags`)
    if (!res.ok) throw new Error()
    console.log('\n  ✅ Ollama is running')
  } catch {
    console.error('\n❌ Ollama is not running. Run: ollama serve')
    process.exit(1)
  }

  const files = fs.readdirSync(CONFIG.pdfFolder)
    .filter(f => f.toLowerCase().endsWith('.pdf'))
    .map(f => path.join(CONFIG.pdfFolder, f))

  if (files.length === 0) {
    console.error(`\n❌ No PDFs found in: ${CONFIG.pdfFolder}`)
    process.exit(1)
  }

  console.log(`\n  📂 Found ${files.length} PDF file(s)`)

  await setupQdrant()
  await setupNeo4j()

  const start = Date.now()
  let processed = 0
  let failed = 0

  for (const filePath of files) {
    try {
      await processPDF(filePath)
      processed++
    } catch (err) {
      failed++
      console.error(`\n  ❌ Failed: ${path.basename(filePath)}: ${err.message}`)
    }
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1)
  console.log(`\n${'═'.repeat(55)}`)
  console.log(`  🎉 Ingestion Complete`)
  console.log(`  ✅ Processed: ${processed} files`)
  if (failed > 0) console.log(`  ❌ Failed:    ${failed} files`)
  console.log(`  ⏱️  Time:      ${elapsed}s`)
  console.log('═'.repeat(55))

  await neo4jDriver.close()
}

main().catch(err => {
  console.error('\n❌ Fatal error:', err)
  process.exit(1)
})
