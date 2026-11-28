import rootConfig from '../../eslint.config.mjs';

export default [
  ...rootConfig,
  {
    rules: {
      // NestJS dependency injection relies on runtime class references via emitDecoratorMetadata.
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
];
