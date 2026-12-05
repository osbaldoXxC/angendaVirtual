// Include application code, including files not imported by a test.
export const applicationCoverage = {
  provider: "v8",
  include: [
    "apps/**/*.{js,jsx,ts,tsx,mjs,cjs}",
    "packages/**/*.{js,jsx,ts,tsx,mjs,cjs}",
  ],
  exclude: [
    "**/node_modules/**",
    "**/tests/**",
    "**/*.{test,spec}.*",
    "**/*.config.*",
    "**/*.d.ts",
  ],
  reporter: ["text", "json-summary", "json"],
};
