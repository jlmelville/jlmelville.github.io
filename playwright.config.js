import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://127.0.0.1:4186', reducedMotion: 'reduce', trace: 'retain-on-failure' },
  webServer: {
    command: 'python3 -m http.server 4186 --bind 127.0.0.1',
    url: 'http://127.0.0.1:4186',
    reuseExistingServer: !process.env.CI,
    stderr: 'ignore'
  }
});
