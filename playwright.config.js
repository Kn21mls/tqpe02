import {defineConfig, devices} from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: 'test-*.spec.js',
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome']}},
    {name: 'firefox', use: {...devices['Desktop Firefox']}},
    {name: 'webkit', use: {...devices['Desktop Safari']}},
    // Phones run in landscape only.
    {name: 'mobile-chrome', use: {...devices['Pixel 5 landscape']}},
    {name: 'mobile-safari', use: {...devices['iPhone 12 landscape']}},
  ],
  webServer: process.env.NIS_TEST_ORIGIN ? undefined : {
    command: 'python3 server.py --host 127.0.0.1 --port 8080',
    url: 'http://127.0.0.1:8080/',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
});
