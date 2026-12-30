import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import deployment from './vercel.json' with { type: 'json' }
export default defineConfig({
  plugins: [react()],
  // Exercise the deployed content policy in the static browser tests.
  preview: { headers: Object.fromEntries(deployment.headers[0].headers.map((h) => [h.key, h.value])) },
  server: { watch: { ignored: ['**/contract/target/**', '**/test-results/**'] } },
})
