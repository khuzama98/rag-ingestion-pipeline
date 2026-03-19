import neo4j from 'neo4j-driver';

import { QdrantClient } from '@qdrant/js-client-rest';

// Use the same config from your ingestion script
const qdrant = new QdrantClient({ url: 'http://localhost:6333' });
const driver = neo4j.driver('bolt://localhost:7687', neo4j.auth.basic("neo4j", "yourpassword123"));

export default async function run({ query }: { query: string }) {
    // 1. Vector Search (Semantic Lookup)
    // This finds the literal descriptions of scenes or people
    const vectorSearch = await qdrant.search("school-pdfs", {
        vector: await getOllamaEmbedding(query), // Re-use your generateEmbedding logic
        limit: 3,
        with_payload: true
    });

    // 2. Graph Search (Relational Lookup)
    // Find entities mentioned in the query and their neighbors
    const session = driver.session();
    const graphSearch = await session.run(`
        MATCH (c:Concept)-[r]-(neighbor)
        WHERE c.name CONTAINS $query OR neighbor.name CONTAINS $query
        RETURN c.name AS from, type(r) AS relationship, neighbor.name AS to
        LIMIT 10
    `, { query });
    
    await session.close();

    // 3. Format for Claude
    const textContext = vectorSearch.map(hit => hit.payload?.text).filter(Boolean).join("\n\n");
    const relationships = graphSearch.records.map(r => 
        `${r.get('from')} --(${r.get('relationship')})--> ${r.get('to')}`
    ).join("\n");

    return `
        TEXTUAL EXCERPTS:
        ${textContext}

        GRAPH RELATIONSHIPS:
        ${relationships}
    `;
}

async function getOllamaEmbedding(text: string) {
  const response = await fetch('http://localhost:11434/api/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'nomic-embed-text', // Match your ingestion model
      prompt: text.slice(0, 4000)
    })
  });
  const data = await response.json();
  return data.embedding;
}