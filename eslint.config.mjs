import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = [
  {
    ignores: ['.next/**', 'node_modules/**', 'server/dist/**', 'server/node_modules/**'],
  },
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/purity': 'off',
    },
  },
];

export default eslintConfig;
