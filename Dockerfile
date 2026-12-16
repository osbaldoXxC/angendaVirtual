FROM node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
WORKDIR /workspace
# Local verification image; no application or production deployment is configured.
RUN npm install --global pnpm@11.25.0 --ignore-scripts
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps ./apps
COPY packages ./packages
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN DATABASE_URL=postgresql://agenda_test:synthetic-test-only@127.0.0.1:5432/agenda_test pnpm --filter @agenda-virtual/backend exec prisma generate
COPY tsconfig.json eslint.config.mjs vitest.config.mjs coverage.config.mjs ./
COPY tests ./tests
COPY experiments/coverage-aggregate.mjs experiments/coverage-aggregate.d.mts ./experiments/
RUN mkdir -p node_modules/.vite-temp node_modules/.vitest-cache apps/backend/node_modules/.vite-temp \
  && chown node:node apps/backend/node_modules/.vite-temp
USER node
# The host verification also runs E2E against the system Microsoft Edge.
CMD ["sh", "-c", "pnpm typecheck && pnpm lint && pnpm test:vitest && node --test apps/web/tests/local-voice-feedback.test.cjs"]
