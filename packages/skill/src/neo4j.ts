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
