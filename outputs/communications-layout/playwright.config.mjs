export default {
  testDir: '.', testMatch: 'verify.spec.ts', timeout: 60000,
  outputDir: './results', use: { baseURL: 'http://localhost:3000', headless: true },
};
