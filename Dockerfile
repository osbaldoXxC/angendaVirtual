FROM node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
WORKDIR /workspace
# Local verification image; no application or production deployment is configured.
RUN npm install --global pnpm@11.25.0 --ignore-scripts
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps ./apps
COPY packages ./packages
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json eslint.config.mjs ./
COPY tests ./tests
USER node
CMD ["pnpm", "test"]
