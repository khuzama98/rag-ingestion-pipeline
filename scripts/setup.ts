#!/usr/bin/env tsx
import * as p from '@clack/prompts'
import { execSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const ENV_FILE = resolve(ROOT, '.env')
const ENV_EXAMPLE = resolve(ROOT, '.env.example')
const OLLAMA_EMBEDDING_MODEL = 'nomic-embed-text'

// ─── Result tracking ──────────────────────────────────────────────────────────

type StepStatus = 'ok' | 'failed' | 'skipped' | 'pending'

interface StepResult {
  label: string
  status: StepStatus
  detail?: string
}

const results: StepResult[] = []
const manualSteps: string[] = []

// ─── .env helpers ────────────────────────────────────────────────────────────

function parseEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    result[trimmed.slice(0, eqIdx)] = trimmed.slice(eqIdx + 1)
  }
  return result
}

function serializeEnv(original: string, updates: Record<string, string>): string {
  return original
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) return line
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx === -1) return line
      const key = trimmed.slice(0, eqIdx)
      if (key in updates) return `${key}=${updates[key]}`
      return line
    })
    .join('\n')
}

// ─── Command helpers ──────────────────────────────────────────────────────────

function runSilent(cmd: string, cwd = ROOT): string {
  return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

function spawnStream(cmd: string, args: string[], cwd = ROOT): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit' })
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} exited with code ${code}`))
    })
  })
}

async function pollUntilReady(
  check: () => Promise<boolean>,
  timeoutMs = 30_000,
): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await check()) return true
    await new Promise((r) => setTimeout(r, 1_000))
  }
  return false
}

// ─── Health checks ────────────────────────────────────────────────────────────

async function checkQdrant(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/readyz`)).ok
  } catch { return false }
}

async function checkOllama(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/api/tags`)).ok
  } catch { return false }
}

async function checkOllamaModel(url: string, model: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/tags`)
    if (!res.ok) return false
    const data = (await res.json()) as { models?: { name: string }[] }
    return (data.models ?? []).some((m) => m.name.startsWith(model))
  } catch { return false }
}

async function checkNeo4j(uri: string, user: string, password: string): Promise<boolean> {
  try {
    const base = uri.replace('bolt://', 'http://').replace('7687', '7474')
    const creds = Buffer.from(`${user}:${password}`).toString('base64')
    const res = await fetch(`${base}/db/data/`, {
      headers: { Authorization: `Basic ${creds}` },
    })
    return res.status < 500
  } catch { return false }
}

// ─── Steps ───────────────────────────────────────────────────────────────────

async function stepPrerequisites(): Promise<boolean> {
  const s = p.spinner()
  s.start('Checking prerequisites')

  const missing: string[] = []
  try { runSilent('docker --version') } catch { missing.push('docker') }
  try { runSilent('pnpm --version') } catch { missing.push('pnpm') }

  const nodeVer = process.versions.node
  const nodeMajor = Number(nodeVer.split('.')[0])

  if (missing.length > 0) {
    s.stop(`Missing required tools: ${missing.join(', ')}`)
    p.note(missing.map((t) => `  • Install ${t}: https://${t}.com`).join('\n'), 'Install missing tools then re-run')
    return false
  }

  if (nodeMajor < 22) {
    s.stop(`Node.js ≥ 22 required (current: ${nodeVer})`)
    return false
  }

  s.stop(`Docker ✓  pnpm ✓  Node ${nodeVer} ✓`)
  return true
}

async function stepEnv(): Promise<boolean> {
  const exampleContent = readFileSync(ENV_EXAMPLE, 'utf8')
  let fileContent = exampleContent

  if (existsSync(ENV_FILE)) {
    fileContent = readFileSync(ENV_FILE, 'utf8')
    const reconfigure = await p.confirm({
      message: '.env already exists. Reconfigure credentials?',
      initialValue: false,
    })
    if (p.isCancel(reconfigure)) { p.cancel('Setup cancelled'); process.exit(0) }
    if (!reconfigure) { p.log.success('.env kept as-is'); return true }
  }

  p.note('Only required credentials are prompted.\nAll other values use defaults from .env.example.', 'Environment setup')

  const apiKey = await p.password({
    message: 'OpenRouter API key (get one at openrouter.ai/keys):',
    validate: (v) => (!v ? 'API key is required' : undefined),
  })
  if (p.isCancel(apiKey)) { p.cancel('Setup cancelled'); process.exit(0) }

  const neo4jPass = await p.password({
    message: 'Neo4j password (used for docker compose + pipeline):',
    validate: (v) => (!v ? 'Password is required' : undefined),
  })
  if (p.isCancel(neo4jPass)) { p.cancel('Setup cancelled'); process.exit(0) }

  writeFileSync(ENV_FILE, serializeEnv(fileContent, {
    OPENROUTER_API_KEY: apiKey as string,
    NEO4J_PASSWORD: neo4jPass as string,
  }), 'utf8')

  p.log.success('.env written')
  return true
}

async function stepServices(): Promise<boolean> {
  const envVars = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {}
  const qdrantUrl = envVars['QDRANT_URL'] ?? 'http://localhost:6333'
  const ollamaUrl = envVars['OLLAMA_URL'] ?? 'http://localhost:11434'
  const neo4jUri = envVars['NEO4J_URI'] ?? 'bolt://localhost:7687'
  const neo4jUser = envVars['NEO4J_USER'] ?? 'neo4j'
  const neo4jPass = envVars['NEO4J_PASSWORD'] ?? ''

  // Start containers
  p.log.step('Starting containers (docker compose up -d)')
  p.log.info('First run may take a few minutes while Docker pulls images...')
  try {
    await spawnStream('docker', ['compose', 'up', '-d'])
    p.log.success('Containers started')
  } catch (err) {
    p.log.error(`docker compose failed: ${String(err)}`)
    return false
  }

  // Health check each service
  const serviceChecks = [
    { name: 'Qdrant',  check: () => checkQdrant(qdrantUrl) },
    { name: 'Neo4j',   check: () => checkNeo4j(neo4jUri, neo4jUser, neo4jPass) },
    { name: 'Ollama',  check: () => checkOllama(ollamaUrl) },
  ]

  let allReady = true
  for (const svc of serviceChecks) {
    const s = p.spinner()
    s.start(`Waiting for ${svc.name}`)
    const ready = await pollUntilReady(svc.check)
    if (ready) {
      s.stop(`${svc.name} ready ✓`)
    } else {
      s.stop(`${svc.name} did not become healthy within 30s`)
      allReady = false
    }
  }

  if (!allReady) return false

  // Check if the embedding model is already pulled in Ollama
  const s = p.spinner()
  s.start(`Checking Ollama model (${OLLAMA_EMBEDDING_MODEL})`)
  const modelReady = await checkOllamaModel(ollamaUrl, OLLAMA_EMBEDDING_MODEL)
  if (modelReady) {
    s.stop(`${OLLAMA_EMBEDDING_MODEL} already pulled ✓`)
  } else {
    s.stop(`${OLLAMA_EMBEDDING_MODEL} not found — pulling now...`)
    try {
      await spawnStream('docker', ['compose', 'exec', 'ollama', 'ollama', 'pull', OLLAMA_EMBEDDING_MODEL])
      p.log.success(`${OLLAMA_EMBEDDING_MODEL} pulled ✓`)
    } catch {
      p.log.warn(`Could not auto-pull model. Pull it manually after setup.`)
      manualSteps.push(`Pull the Ollama embedding model:\n   docker compose exec ollama ollama pull ${OLLAMA_EMBEDDING_MODEL}`)
    }
  }

  return true
}

async function stepBuild(): Promise<boolean> {
  p.log.step('Installing dependencies (pnpm install)')
  try {
    await spawnStream('pnpm', ['install'])
    p.log.success('Dependencies installed ✓')
  } catch (err) {
    p.log.error(`pnpm install failed: ${String(err)}`)
    return false
  }

  // Clean stale .tsbuildinfo cache before building to avoid tsc skipping output
  p.log.step('Building TypeScript (pnpm clean && pnpm build)')
  try {
    await spawnStream('pnpm', ['clean'])
  } catch {
    // clean failing is non-fatal (no prior build artifacts)
  }
  try {
    await spawnStream('pnpm', ['build'])
  } catch (err) {
    p.log.error(`Build failed: ${String(err)}`)
    return false
  }

  const distEntry = resolve(ROOT, 'packages/ingestion/dist/pipeline.js')
  if (!existsSync(distEntry)) {
    p.log.error('Build reported success but dist/pipeline.js was not created. Check TypeScript errors above.')
    return false
  }

  p.log.success('Build complete ✓')
  return true
}

async function stepRun(): Promise<boolean> {
  const pdfFolder = resolve(ROOT, 'pdfs')
  const hasPdfDir = existsSync(pdfFolder)
  const pdfs = hasPdfDir
    ? readdirSync(pdfFolder).filter((f) => f.toLowerCase().endsWith('.pdf'))
    : []

  if (!hasPdfDir || pdfs.length === 0) {
    const reason = !hasPdfDir ? './pdfs directory does not exist' : 'no .pdf files in ./pdfs'
    p.log.warn(`Pipeline skipped — ${reason}`)
    manualSteps.push(
      `Add PDF files to run the pipeline:\n   mkdir -p pdfs && cp your-files.pdf pdfs/\n   Then run: pnpm ingest  (select only "Run ingestion pipeline")`,
    )
    // This is a pending state, not a hard failure — other steps succeeded
    results.push({ label: 'Run ingestion pipeline', status: 'pending', detail: reason })
    return true  // don't block the summary or ask "continue?"
  }

  p.log.info(`Found ${pdfs.length} PDF file(s) — starting pipeline...`)
  console.log()

  try {
    await spawnStream('node', ['packages/ingestion/dist/pipeline.js'])
    return true
  } catch (err) {
    p.log.error(String(err))
    return false
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const STEP_MAP = {
  prerequisites: { label: 'Check prerequisites',                     fn: stepPrerequisites },
  env:           { label: 'Setup .env file',                         fn: stepEnv           },
  services:      { label: 'Start services (Qdrant, Neo4j, Ollama)',   fn: stepServices      },
  build:         { label: 'Install dependencies & build TypeScript',  fn: stepBuild         },
  run:           { label: 'Run ingestion pipeline',                   fn: stepRun           },
} as const

type StepKey = keyof typeof STEP_MAP

function printSummary(selected: StepKey[]): void {
  const STATUS_ICON: Record<StepStatus, string> = {
    ok:      '✓',
    failed:  '✗',
    skipped: '○',
    pending: '◇',
  }

  console.log('\n' + '─'.repeat(54))
  console.log('  Setup Summary')
  console.log('─'.repeat(54))

  for (const key of selected) {
    const r = results.find((x) => x.label === STEP_MAP[key].label)
    if (!r) continue
    const icon = STATUS_ICON[r.status]
    const detail = r.detail ? `  (${r.detail})` : ''
    console.log(`  ${icon}  ${r.label}${detail}`)
  }

  console.log('─'.repeat(54))

  if (manualSteps.length > 0) {
    console.log('\n  Action required — complete these steps manually:\n')
    manualSteps.forEach((step, i) => {
      console.log(`  ${i + 1}. ${step}\n`)
    })
    console.log('─'.repeat(54))
  }
}

async function main(): Promise<void> {
  console.clear()
  p.intro('RAG Pipeline Setup')

  const selected = await p.multiselect({
    message: 'Select steps to run (space to toggle, enter to confirm):',
    options: (Object.entries(STEP_MAP) as [StepKey, { label: string }][]).map(([value, { label }]) => ({
      value,
      label,
    })),
    initialValues: ['prerequisites', 'env', 'services', 'build', 'run'] as StepKey[],
    required: true,
  })

  if (p.isCancel(selected)) { p.cancel('Setup cancelled'); process.exit(0) }

  const keys = (selected as unknown) as StepKey[]

  // Mark non-selected steps as skipped
  for (const key of Object.keys(STEP_MAP) as StepKey[]) {
    if (!keys.includes(key)) {
      results.push({ label: STEP_MAP[key].label, status: 'skipped' })
    }
  }

  console.log()

  for (const key of keys) {
    const step = STEP_MAP[key]

    // stepRun manages its own result entry when PDFs are missing
    const managesOwnResult = key === 'run'

    const ok = await step.fn()

    if (!managesOwnResult) {
      results.push({ label: step.label, status: ok ? 'ok' : 'failed' })
    }

    if (!ok) {
      const cont = await p.confirm({
        message: `${step.label} failed. Continue with remaining steps?`,
        initialValue: false,
      })
      if (p.isCancel(cont) || !cont) {
        printSummary(keys)
        p.outro('Setup stopped.')
        process.exit(1)
      }
    }

    console.log()
  }

  printSummary(keys)

  const failed = results.filter((r) => r.status === 'failed').length
  const pending = results.filter((r) => r.status === 'pending').length

  if (failed === 0 && pending === 0) {
    p.outro('Pipeline is running. All steps complete.')
  } else if (failed === 0) {
    p.outro('Setup complete. See action items above to finish.')
  } else {
    p.outro('Setup finished with errors — review the summary above.')
  }
}

main().catch((err: unknown) => {
  p.log.error(String(err))
  process.exit(1)
})
