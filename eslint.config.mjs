import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "dist/**",
      "docs/**",
      "agenda-virtual/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ["apps/web/src/**/*.jsx"],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
);
