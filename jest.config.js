/**
 * Two projects:
 *  - "logic": fast pure-function/node tests (ts-jest). The bulk of the suite.
 *  - "components": React Native render tests (jest-expo) for screens and UI.
 *
 * Component tests are *.test.tsx so they route to the RN environment;
 * logic tests stay as *.test.ts under node.
 *
 * NOTE: the 'components' project transpiles via babel (jest-expo) and does
 * NOT typecheck. A component test with a malformed fixture will pass here and
 * only fail under `npx tsc --noEmit`. Always run both before pushing.
 */
module.exports = {
  projects: [
    {
      displayName: 'logic',
      preset: 'ts-jest',
      testEnvironment: 'node',
      moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
      transform: {
        '^.+\\.(ts|tsx)$': [
          'ts-jest',
          {
            tsconfig: {
              jsx: 'react',
              esModuleInterop: true,
              allowSyntheticDefaultImports: true,
            },
          },
        ],
      },
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
      },
      testMatch: ['**/__tests__/**/*.test.(ts|js)'],
    },
    {
      displayName: 'components',
      preset: 'jest-expo',
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
      },
      testMatch: ['**/__tests__/**/*.test.tsx'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.components.js'],
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg|react-native-reanimated|@shopify/flash-list|lucide-react-native))',
      ],
    },
  ],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts', '!src/**/__tests__/**'],
};
