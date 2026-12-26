import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'

export function chrome() {
  const executablePath = process.env.CHROME_PATH || [
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].find(existsSync)
  return chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dev-shm-usage']
  })
}
