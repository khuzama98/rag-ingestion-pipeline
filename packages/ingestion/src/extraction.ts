import { z } from 'zod'
import type pino from 'pino'
import { withRetry } from './utils.js'

export interface Relationship {
  from: string
  to: string
  type: string
}

export interface ExtractionResult {
  entities: string[]
  relationships: Relationship[]
}

const VALID_REL_TYPES = [
  'RELATES_TO', 'DEFINES', 'LEADS_TO', 'PART_OF',
  'DEPENDS_ON', 'CAUSES', 'INVOLVES',
] as const

export type ValidRelType = typeof VALID_REL_TYPES[number]

const ExtractionSchema = z.object({
  entities: z.array(z.string().max(20)).min(1).max(8),
  relationships: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      type: z.string(),
    })
  ).max(10),
})

const SYSTEM_PROMPT = `Extract key concepts and relationships from the text.
Return ONLY valid JSON, no markdown, no explanation.
Format:
{
  "entities": ["Concept1", "Concept2"],
  "relationships": [
    { "from": "Concept1", "to": "Concept2", "type": "RELATES_TO" }
  ]
}
Rules (hard limits — do not exceed):
- entities: 3 to 8 items maximum. Each name must be 1-3 words, 20 characters or fewer.
- relationships: 10 items maximum. Only use these types: RELATES_TO, DEFINES, LEADS_TO, PART_OF, DEPENDS_ON, CAUSES, INVOLVES.
- Prefer fewer, more specific entities over many vague ones.`

export async function extractEntities(
  text: string,
  chunkId: string,
  openrouterKey: string,
  chatModel: string,
  logger: pino.Logger,
): Promise<ExtractionResult> {
  return withRetry(async () => {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openrouterKey}`,
        'HTTP-Referer': 'http://localhost',
        'X-Title': 'RAG Ingestion Pipeline',
      },
      body: JSON.stringify({
        model: chatModel,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text.slice(0, 1500) },
        ],
      }),
    })

    if (!response.ok) {
      throw new Error(`OpenRouter error: ${response.status} ${await response.text()}`)
    }

    const data = (await response.json()) as {
      choices: Array<{ message: { content: string } }>
    }

    // noUncheckedIndexedAccess: guard array[0] access
    const rawContent = data.choices[0]?.message?.content
    if (rawContent == null) {
      logger.warn({ chunkId }, 'OpenRouter returned no content')
      return { entities: [], relationships: [] }
    }

    const cleaned = rawContent
      .trim()
      .replace(/^```json\n?/, '')
      .replace(/\n?```$/, '')
      .trim()

    let raw: unknown
    try {
      raw = JSON.parse(cleaned)
    } catch {
      // TS-07: log chunkId + raw response — never swallow silently
      logger.warn({ chunkId, raw: cleaned }, 'entity parse failure — skipping chunk')
      return { entities: [], relationships: [] }
    }

    // Clamp over-sized arrays before validation so LLM over-generation doesn't skip the chunk
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>
      if (Array.isArray(obj['entities']) && obj['entities'].length > 8) {
        logger.warn({ chunkId, count: obj['entities'].length }, 'too many entities — truncating to 8')
        obj['entities'] = (obj['entities'] as unknown[]).slice(0, 8)
      }
      if (Array.isArray(obj['relationships']) && obj['relationships'].length > 10) {
        logger.warn({ chunkId, count: obj['relationships'].length }, 'too many relationships — truncating to 10')
        obj['relationships'] = (obj['relationships'] as unknown[]).slice(0, 10)
      }
      // Truncate entity names that exceed the 20-char limit
      if (Array.isArray(obj['entities'])) {
        obj['entities'] = (obj['entities'] as unknown[]).map((e) =>
          typeof e === 'string' && e.length > 20 ? e.slice(0, 20).trim() : e,
        )
      }
    }

    let parsed: z.infer<typeof ExtractionSchema>
    try {
      parsed = ExtractionSchema.parse(raw)
    } catch (err) {
      if (err instanceof z.ZodError) {
        // DATA-01: schema validation failure — log and skip
        logger.warn({ chunkId, issues: err.issues }, 'extraction failed schema validation — skipping chunk')
      } else {
        logger.warn({ chunkId, raw: cleaned }, 'entity parse failure — skipping chunk')
      }
      return { entities: [], relationships: [] }
    }

    // DATA-02: filter relationships to whitelist types, drop unrecognized ones individually
    const validRels = parsed.relationships.filter(
      (r): r is { from: string; to: string; type: ValidRelType } =>
        (VALID_REL_TYPES as readonly string[]).includes(r.type)
    )
    const droppedCount = parsed.relationships.length - validRels.length
    if (droppedCount > 0) {
      logger.warn({ chunkId, droppedCount }, 'dropped relationships with unrecognized types')
    }

    // DATA-03: normalize entity names and relationship from/to before returning
    const normalizedEntities = parsed.entities.map(name => name.toLowerCase().trim())
    const normalizedRelationships = validRels.map(r => ({
      from: r.from.toLowerCase().trim(),
      to: r.to.toLowerCase().trim(),
      type: r.type,
    }))

    return { entities: normalizedEntities, relationships: normalizedRelationships }
  })
}
