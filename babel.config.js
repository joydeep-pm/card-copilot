module.exports = function (api) {
  // Tests mock whole packages, so they keep the original imports.
  const isTest = api.env('test');
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      ...(isTest ? [] : ['./scripts/babel/direct-imports']),
      ['inline-import', { extensions: ['.sql'] }],
      'react-native-reanimated/plugin',
    ],
  };
};
