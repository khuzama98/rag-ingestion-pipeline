import neo4j, { type Driver, type Session } from 'neo4j-driver'
import type pino from 'pino'

export function createDriver(): Driver {
  return neo4j.driver(
    process.env['NEO4J_URI'] ?? 'bolt://localhost:7687',
    neo4j.auth.basic(
      process.env['NEO4J_USER'] ?? 'neo4j',
      process.env['NEO4J_PASSWORD'] ?? '',
    ),
  )
}

export async function withSession<T>(
  driver: Driver,
  fn: (session: Session) => Promise<T>,
): Promise<T> {
  const session = driver.session()
  try {
    return await fn(session)
  } finally {
    await session.close()
  }
}

export async function setupNeo4j(driver: Driver, logger: pino.Logger): Promise<void> {
  await withSession(driver, async session => {
    await session.run(`CREATE INDEX concept_name IF NOT EXISTS FOR (c:Concept) ON (c.name)`)
    await session.run(`CREATE INDEX document_name IF NOT EXISTS FOR (d:Document) ON (d.name)`)
    await session.run(`CREATE INDEX chunk_qdrant_id IF NOT EXISTS FOR (ch:Chunk) ON (ch.qdrantId)`)
  })
  logger.info('Neo4j indexes ready')
}

export async function createDocumentNode(
  driver: Driver,
  fileName: string,
  pages: number,
): Promise<void> {
  await withSession(driver, async session => {
    await session.run(
      `MERGE (d:Document {name: $fileName})
       SET d.pages = $pages, d.ingestedAt = $ingestedAt`,
      { fileName, pages, ingestedAt: new Date().toISOString() },
    )
  })
}

export async function saveToNeo4j(
  driver: Driver,
  entities: string[],
  relationships: Array<{ from: string; to: string; type: string }>,
  fileName: string,
  qdrantId: string,
  chunkIndex: number,
): Promise<void> {
  await withSession(driver, async session => {
    await session.run(
      `MERGE (d:Document {name: $fileName})
       MERGE (ch:Chunk {qdrantId: $qdrantId})
       SET ch.chunkIndex = $chunkIndex, ch.source = $fileName
       MERGE (d)-[:HAS_CHUNK]->(ch)`,
      { fileName, qdrantId, chunkIndex },
    )

    if (entities.length > 0) {
      await session.run(
        `UNWIND $entities AS name
         MERGE (c:Concept {name: name})
         WITH c
         MATCH (ch:Chunk {qdrantId: $qdrantId})
         MERGE (ch)-[:EXTRACTED_ENTITY]->(c)`,
        { entities, qdrantId },
      )
    }

    for (const rel of relationships) {
      if (!rel.from || !rel.to || !rel.type) continue
      const relType = rel.type.replace(/[^A-Z_]/g, '').toUpperCase() || 'RELATES_TO'
      await session.run(
        `MERGE (a:Concept {name: $from})
         MERGE (b:Concept {name: $to})
         MERGE (a)-[:${relType} {source: $source}]->(b)`,
        { from: rel.from, to: rel.to, source: fileName },
      )
    }
  })
}
