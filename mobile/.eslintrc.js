// ESLint with Expo's recommended rules (React, React Hooks, TypeScript, imports).
// Run with `npm run lint` or `task lint:app` from the project root.
module.exports = {
  root: true,
  extends: 'expo',
  ignorePatterns: ['/android', '/ios', '/dist', '/node_modules', '/.expo'],
  overrides: [
    {
      files: ['**/__tests__/**', '**/*.test.ts', '**/*.test.tsx'],
      env: { jest: true },
    },
    {
      // Build-time Node scripts (config plugins, helper scripts).
      files: ['plugins/**/*.js', 'scripts/**/*.js', '.eslintrc.js'],
      env: { node: true },
    },
  ],
};
