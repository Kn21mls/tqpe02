import {defineConfig, devices} from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: 'test-*.spec.js',
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome']}},
    {name: 'firefox', use: {...devices['Desktop Firefox']}},
    {name: 'webkit', use: {...devices['Desktop Safari']}},
    {name: 'mobile-chrome', use: {...devices['Pixel 5']}},
    {name: 'mobile-safari', use: {...devices['iPhone 12']}},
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
