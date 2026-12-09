
export default {
  root: "C:\\HSE\\outputs\\qr-photo-diagnostics",
  resolve: { alias: { '@': "C:\\HSE\\ma-hse" } },
  test: {
    environment: 'node', globals: true, include: ['*-diagnostic.test.ts'],
    setupFiles: ["C:\\HSE\\ma-hse\\tests\\unit\\setup.ts"],
    testNamePattern: 'diagnostic:',
  },
};
