// skills/velorath-lore/index.js
// Thin shim — all retrieval logic lives in @rag/skill.
// Dynamic import() is required: @rag/skill outputs ESM and cannot be require()d.

export async function run({ query }) {
  const { run: skillRun } = await import('@rag/skill')
  return skillRun({ query })
}

// CLI entry point
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const query = process.argv[2]
  if (!query) {
    console.error('Usage: node skills/velorath-lore/index.js "<query>"')
    process.exit(1)
  }
  run({ query })
    .then((result) => console.log(result))
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
