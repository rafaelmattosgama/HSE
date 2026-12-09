export default {
  root: "C:/HSE/ma-hse",
  resolve: { alias: { "@": "C:/HSE/ma-hse", "vitest": "C:/HSE/ma-hse/node_modules/vitest/dist/index.js", "sharp": "C:/HSE/ma-hse/node_modules/sharp/lib/index.js" } },
  test: {
    environment: "node",
    include: ["../outputs/sewo-qa.test.ts"],
    setupFiles: ["C:/HSE/ma-hse/tests/unit/setup.ts"],
  },
};
