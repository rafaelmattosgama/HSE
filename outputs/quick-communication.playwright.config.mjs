export default {
  testDir: '../ma-hse/tests/e2e',
  testMatch: 'quick-communication.spec.ts',
  timeout: 60000,
  outputDir: './quick-communication-test-results',
  use: { baseURL: process.env.QUICK_COMMUNICATION_TEST_URL ?? 'http://localhost:3000', headless: true },
};
