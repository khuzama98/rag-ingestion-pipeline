import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs')

import fs from 'node:fs'
import { checkPdfFolder } from './preflight.js'

describe('checkPdfFolder — SEC-03 three-state pre-flight', () => {
  beforeEach(() => {
    vi.spyOn(process, 'exit').mockImplementation((_code) => {
      throw new Error(`process.exit(${_code})`)
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('exits with code 1 and "not found" message when folder does not exist', () => {
    vi.mocked(fs.existsSync).mockReturnValue(false)
    expect(() => checkPdfFolder('/missing/pdfs')).toThrow('process.exit(1)')
    const errors = (console.error as ReturnType<typeof vi.spyOn>).mock.calls.flat().join('\n')
    expect(errors.toLowerCase()).toMatch(/not found|does not exist/)
  })

  it('exits with code 1 and "empty" message when folder exists but has no PDFs', () => {
    vi.mocked(fs.existsSync).mockReturnValue(true)
    vi.mocked(fs.readdirSync).mockReturnValue([])
    expect(() => checkPdfFolder('/empty/pdfs')).toThrow('process.exit(1)')
    const errors = (console.error as ReturnType<typeof vi.spyOn>).mock.calls.flat().join('\n')
    expect(errors.toLowerCase()).toMatch(/empty|no pdf/)
  })

  it('exits with code 1 and extension message when folder has only non-pdf files', () => {
    vi.mocked(fs.existsSync).mockReturnValue(true)
    vi.mocked(fs.readdirSync).mockReturnValue(['readme.txt', 'data.csv'] as never)
    expect(() => checkPdfFolder('/no-pdfs')).toThrow('process.exit(1)')
    const errors = (console.error as ReturnType<typeof vi.spyOn>).mock.calls.flat().join('\n')
    expect(errors.toLowerCase()).toMatch(/\.pdf|extension|no pdf/)
  })

  it('returns pdf file paths and logs when folder has PDFs', () => {
    vi.mocked(fs.existsSync).mockReturnValue(true)
    vi.mocked(fs.readdirSync).mockReturnValue(['a.pdf', 'b.PDF', 'ignore.txt'] as never)
    const result = checkPdfFolder('/good/pdfs')
    expect(result).toHaveLength(2)
    expect(console.log).toHaveBeenCalled()
  })
})
