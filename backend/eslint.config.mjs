// Config em .mjs (em vez de .js) porque o package.json deste app é
// "type": "commonjs" — o ESLint sempre carrega eslint.config.* via import,
// e a extensão .mjs força modo ESM independente do "type" do pacote.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
  prettier
);
