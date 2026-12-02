/**
 * Bündelt src/core/planerKern.ts für die Edge Function `planer`.
 *
 *   node scripts/build-planer.mjs
 *
 * Nötig nach jeder Änderung an erinnerungen.ts, tagesplan.ts, termine.ts,
 * recurrence.ts, planner.ts oder dates.ts. `tests/planer-kern.test.ts` schlägt
 * fehl, solange das Bündel nicht zum Quelltext passt.
 */
import { buildSync } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const WURZEL = fileURLToPath(new URL('..', import.meta.url))
export const ZIEL = path.join(WURZEL, 'supabase/functions/planer/kern.generated.ts')

export function baueKern() {
  const { outputFiles } = buildSync({
    absWorkingDir: WURZEL,
    entryPoints: ['src/core/planerKern.ts'],
    bundle: true, format: 'esm', target: 'es2022', charset: 'utf8', write: false,
  })
  return `// @ts-nocheck\n// Erzeugt von scripts/build-planer.mjs – nicht von Hand ändern.\n${outputFiles[0].text}`.replace(/\r\n/g, '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(ZIEL, baueKern())
  console.log('geschrieben:', path.relative(WURZEL, ZIEL))
}
