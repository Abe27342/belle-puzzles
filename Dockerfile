FROM node:22 AS runtime

WORKDIR /usr/src/app

RUN corepack enable

# Files required by pnpm install
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ ./patches/

RUN pnpm fetch

# Bundle remaining app source
COPY . .

RUN pnpm install --frozen-lockfile -r --offline

RUN pnpm --filter @belle-puzzles/bot... build

EXPOSE 3000

FROM runtime AS combined
CMD ["node", "packages/bot/dist/combined.js"]

# Keep the existing deployment bot-only unless the combined target is requested.
FROM runtime AS bot
CMD npm run start:bot
