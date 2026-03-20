import neo4j, { type Driver, type Session } from 'neo4j-driver'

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

export async function getRelatedConcepts(
  driver: Driver,
  entityNames: string[],
  depth = 1,
): Promise<string[]> {
  if (entityNames.length === 0) return []
  return withSession(driver, async session => {
    const result = await session.run(
      `MATCH (c:Concept)-[*1..${depth}]-(related:Concept)
       WHERE c.name IN $names
       RETURN DISTINCT related.name AS name`,
      { names: entityNames },
    )
    return result.records
      .map(r => r.get('name') as string)
      .filter((n): n is string => typeof n === 'string')
  })
}
