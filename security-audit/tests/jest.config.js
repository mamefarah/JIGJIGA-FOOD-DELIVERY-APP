const path = require('path');

const backendDir = path.join(__dirname, '..', '..', 'backend');

/**
 * Standalone Jest config for the REDTEAM verification audit's reproduction
 * tests. These import the real backend service classes directly (no source
 * changes) and mock Prisma/PaymentProviderPort/global fetch — no network
 * calls, no real database, no real Chapa/Firebase/SMS/Maps services.
 *
 * `rootDir` is set to `backend/` (not this directory) purely so ts-jest and
 * node_modules resolve exactly as they do for the backend's own test suite;
 * `roots` points back here so Jest still discovers and runs these files.
 *
 * Run from anywhere with:
 *   cd backend && npx jest --config ../security-audit/tests/jest.config.js
 */
module.exports = {
  rootDir: backendDir,
  roots: [__dirname],
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: path.join(backendDir, 'tsconfig.json') }],
  },
  testEnvironment: 'node',
};
