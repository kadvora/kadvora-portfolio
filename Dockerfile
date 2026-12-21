FROM node:26-bookworm-slim AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/lib/legal.ts ./src/lib/legal.ts
COPY --from=build /app/scripts/serve.mjs ./scripts/serve.mjs
COPY --from=build /app/private-assets/images/projects ./private-assets/images/projects
USER node
EXPOSE 8080
CMD ["node", "scripts/serve.mjs"]
