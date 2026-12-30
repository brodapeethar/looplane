import { defineConfig } from '@playwright/test'

const port = Number(process.env.UI_PORT ?? 5186)
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: './e2e',
  use: { baseURL, launchOptions: { executablePath: process.env.CHROME_BIN } },
  workers: 1,
  webServer: { command: 'npm run start', env: { PORT: String(port) }, url: baseURL, timeout: 30000 },
  reporter: 'list',
})
