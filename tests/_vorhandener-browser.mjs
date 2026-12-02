/**
 * Browser-Prüfungen mit dem Browser laufen lassen, der schon auf dem Rechner
 * liegt, wenn Playwright nach einer anderen Fassung fragt.
 *
 *   node --import ./tests/_vorhandener-browser.mjs tests/heute-mobil-e2e.mjs
 *
 * LIFEHUB_VOLLER_BROWSER=1 nimmt den vollen statt des abgespeckten Browsers
 * (nötig für mitteilungen-e2e.mjs: der abgespeckte verbietet Mitteilungen).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ordner = path.join(os.homedir(), 'AppData/Local/ms-playwright')
const voll = process.env.LIFEHUB_VOLLER_BROWSER === '1'
const [praefix, datei] = voll
  ? ['chromium-', 'chrome-win64/chrome.exe']
  : ['chromium_headless_shell-', 'chrome-headless-shell-win64/chrome-headless-shell.exe']
const pfad = (fs.existsSync(ordner) ? fs.readdirSync(ordner) : [])
  .filter((n) => n.startsWith(praefix)).sort().reverse()
  .map((n) => path.join(ordner, n, datei)).find((p) => fs.existsSync(p))

if (pfad) {
  const mit = (o = {}) => {
    const { channel, ...rest } = o
    return { ...rest, executablePath: pfad, args: [...(o.args ?? []), ...(voll ? ['--headless=new'] : [])] }
  }
  const start = chromium.launch.bind(chromium)
  const fest = chromium.launchPersistentContext.bind(chromium)
  chromium.launch = (o) => start(mit(o))
  chromium.launchPersistentContext = (d, o) => fest(d, mit(o))
}
