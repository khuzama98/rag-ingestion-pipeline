import fs from 'node:fs'
import path from 'node:path'

/**
 * Pre-flight check for the PDF input folder.
 * Distinguishes three states:
 *   1. Folder does not exist → error + exit(1)
 *   2. Folder exists but contains no .pdf files → error + exit(1)
 *   3. Folder has PDF files → log count + return absolute paths
 *
 * @param pdfFolder - Relative or absolute path to the PDF directory
 * @returns Array of absolute paths to .pdf files (only on State 3)
 */
export function checkPdfFolder(pdfFolder: string): string[] {
  const resolved = path.resolve(pdfFolder)

  // State 1: folder does not exist at all
  if (!fs.existsSync(resolved)) {
    console.error(`Error: PDF folder does not exist: ${resolved}`)
    console.error('Create the folder and place .pdf files in it, then re-run.')
    process.exit(1)
  }

  const allFiles = fs.readdirSync(resolved) as string[]
  const pdfFiles = allFiles.filter(f => f.toLowerCase().endsWith('.pdf'))

  // State 2: folder exists but contains no PDF files
  if (pdfFiles.length === 0) {
    const detail =
      allFiles.length === 0
        ? 'The folder is empty.'
        : `The folder contains ${allFiles.length} file(s) but none have a .pdf extension.`
    console.error(`Error: No PDF files found in: ${resolved}`)
    console.error(detail)
    console.error('Add .pdf files to the folder and re-run.')
    process.exit(1)
  }

  // State 3: folder has PDF files — proceed
  console.log(`PDF folder ready: ${resolved} (${pdfFiles.length} file(s) found)`)
  return pdfFiles.map(f => path.join(resolved, f))
}
