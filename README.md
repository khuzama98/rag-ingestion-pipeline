# Velorath Chronicles RAG Pipeline

Ingest PDF documents into a hybrid vector + knowledge graph store, then query them through a Claude agent skill.

## How it works

```
PDFs  →  [ingestion pipeline]  →  Qdrant (vector)  +  Neo4j (graph)
                                         ↓
                               [velorath-lore skill]
                                         ↓
                                 Claude agent query
```

1. **Ingestion** — `packages/ingestion` reads PDFs, chunks the text, embeds chunks via Ollama, stores them in Qdrant, and extracts named entities/relationships into Neo4j via an LLM (OpenRouter).
2. **Retrieval** — `packages/skill` (@rag/skill) accepts a query, runs parallel vector search (Qdrant) and graph traversal (Neo4j), and returns formatted context.
3. **Agent skill** — `skills/velorath-lore/index.js` is a thin shim that registers the skill with Claude and delegates all logic to `@rag/skill`.

## Prerequisites

| Service | Purpose | Default URL |
|---------|---------|-------------|
| [Ollama](https://ollama.com) | Text embeddings | `http://localhost:11434` |
| [Qdrant](https://qdrant.tech) | Vector storage | `http://localhost:6333` |
| [Neo4j](https://neo4j.com) | Knowledge graph | `bolt://localhost:7687` |
| [OpenRouter](https://openrouter.ai) | LLM entity extraction | API key required |

**Ollama model** — install the embedding model before running:
```bash
ollama pull nomic-embed-text
```

## Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment
cp .env.example .env
# Edit .env — set OPENROUTER_API_KEY and NEO4J_PASSWORD at minimum

# 3. Build packages
pnpm build
```

## Running the ingestion pipeline

```bash
# Place PDF files in ./pdfs/ (or set PDF_FOLDER in .env)
mkdir pdfs
cp /path/to/your/documents/*.pdf pdfs/

# Run the pipeline
node packages/ingestion/dist/pipeline.js
```

The pipeline will:
- Verify Ollama, Qdrant, and Neo4j are reachable
- Create the Qdrant collection and Neo4j indexes if they don't exist
- Process each PDF: extract text → chunk → embed → store in Qdrant → extract entities → write to Neo4j
- Log structured JSON to stdout (set `LOG_LEVEL=debug` for verbose output)

## Querying (standalone)

```bash
node skills/velorath-lore/index.js "Who is Zara Undvel?"
```

## Using the Claude agent skill

Register `skills/velorath-lore/` in your Claude Desktop config:

```json
{
  "skills": [
    { "path": "/path/to/project/skills/velorath-lore" }
  ]
}
```

Claude will use the `search_velorath_lore` tool automatically when answering lore questions.

## Environment variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OPENROUTER_API_KEY` | Yes | — | OpenRouter API key for entity extraction LLM |
| `NEO4J_PASSWORD` | Yes | — | Neo4j database password |
| `QDRANT_URL` | No | `http://localhost:6333` | Qdrant endpoint |
| `COLLECTION_NAME` | No | `school-pdfs` | Qdrant collection name |
| `NEO4J_URI` | No | `bolt://localhost:7687` | Neo4j bolt URI |
| `NEO4J_USER` | No | `neo4j` | Neo4j username |
| `OLLAMA_URL` | No | `http://localhost:11434` | Ollama endpoint |
| `PDF_FOLDER` | No | `./pdfs` | Path to PDF input directory |
| `CIRCUIT_BREAKER_THRESHOLD` | No | `3` | Consecutive failures before skipping a service |

## Development

```bash
# Run tests
pnpm test                              # all packages
pnpm --filter @rag/ingestion test      # ingestion only
pnpm --filter @rag/skill test          # skill only

# Type checking
pnpm typecheck

# Build
pnpm build
```

## Project structure

```
packages/
  ingestion/       @rag/ingestion — PDF ingestion pipeline
    src/
      pipeline.ts  CLI entry point and orchestrator
      pdf.ts       PDF text extraction and chunking
      embedding.ts Ollama embedding generation
      extraction.ts LLM entity/relationship extraction (Zod-validated)
      qdrant.ts    Qdrant vector store operations
      neo4j.ts     Neo4j graph write operations
      config.ts    Zod-validated environment config
      utils.ts     CircuitBreaker, retry helpers
      preflight.ts PDF folder validation

  skill/           @rag/skill — retrieval library
    src/
      index.ts     run({ query }) entry point
      embedding.ts Query embedding via Ollama
      qdrant.ts    Vector search
      neo4j.ts     Graph traversal
      format.ts    Result formatting

  types/           @rag/types — shared TypeScript types

skills/
  velorath-lore/
    index.js       Thin shim — delegates to @rag/skill
    SKILL.md       Claude agent skill definition
```
