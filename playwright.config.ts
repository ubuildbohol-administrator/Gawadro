import { defineConfig } from '@playwright/test'

// Runs against the production build, because that is where the security policy applies.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 4,
  // The timing test runs alone, after the others, so its numbers are not skewed.
  projects: [
    { name: 'app', grepInvert: /@timing/ },
    { name: 'timing', grep: /@timing/, dependencies: ['app'] },
  ],
  use: {
    baseURL: 'http://localhost:4319',
    // Windows always has Edge; elsewhere run `npx playwright install chromium` once.
    channel: process.platform === 'win32' ? 'msedge' : undefined,
  },
  // Own port, so the tests also run while `npm run preview` is open.
  webServer: { command: 'npx vite preview --port 4319 --strictPort --bypass-lock', url: 'http://localhost:4319', reuseExistingServer: false },
})
