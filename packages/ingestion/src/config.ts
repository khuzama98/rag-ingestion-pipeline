import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  // Required — no defaults; process exits if missing or empty
  OPENROUTER_API_KEY: z.string().min(1, 'OPENROUTER_API_KEY must not be empty'),
  NEO4J_PASSWORD: z.string().min(1, 'NEO4J_PASSWORD must not be empty'),

  // Optional with sensible defaults
  QDRANT_URL: z.string().url().default('http://localhost:6333'),
  COLLECTION_NAME: z.string().default('school-pdfs'),
  NEO4J_URI: z.string().default('bolt://localhost:7687'),
  NEO4J_USER: z.string().default('neo4j'),
  OLLAMA_URL: z.string().url().default('http://localhost:11434'),
  PDF_FOLDER: z.string().default('./pdfs'),
  CIRCUIT_BREAKER_THRESHOLD: z.coerce.number().int().min(1).default(3),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  const lines = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`)
  console.error('Configuration error — missing or invalid environment variables:')
  console.error(lines.join('\n'))
  console.error('\nSee .env.example for the full list of required variables.')
  process.exit(1)
}

export const env = parsed.data
