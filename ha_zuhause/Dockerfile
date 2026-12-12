FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY src/ src/
COPY web/ web/
RUN npm run build
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim
ARG BUILD_ARCH
ARG BUILD_VERSION
LABEL io.hass.type="addon" \
      io.hass.name="HA Zuhause" \
      io.hass.description="Home Assistant dashboard relay for Samsung Tizen televisions" \
      io.hass.arch="${BUILD_ARCH}" \
      io.hass.version="${BUILD_VERSION}"
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules/ node_modules/
COPY --from=build /app/web/ web/
COPY scripts/ scripts/
ENV NODE_ENV=production Q6_FFMPEG=/usr/bin/ffmpeg
EXPOSE 8766
ENTRYPOINT ["node", "/app/scripts/run-addon.mjs"]
