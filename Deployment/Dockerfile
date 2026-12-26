FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS studio-build
WORKDIR /repo/Studio
COPY Studio/package*.json ./
RUN npm ci
COPY Studio/ ./
ARG VITE_OIDC_AUTHORITY
ARG VITE_OIDC_CLIENT_ID
ARG VITE_API_BASE_URL=/api
ENV VITE_OIDC_AUTHORITY=$VITE_OIDC_AUTHORITY VITE_OIDC_CLIENT_ID=$VITE_OIDC_CLIENT_ID VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
RUN setcap -r /usr/bin/caddy && mkdir -p /srv /data /config && chown -R 10001:10001 /data /config
COPY --from=studio-build /repo/Studio/dist /srv
COPY Deployment/Caddyfile /etc/caddy/Caddyfile
USER 10001:10001

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS platform
WORKDIR /repo/Platform
COPY Platform/package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node Platform/src ./src
COPY --chown=node:node Studio/src/network/projects.ts /repo/Studio/src/network/projects.ts
COPY --chown=node:node Studio/src/network/dossierDetails.ts /repo/Studio/src/network/dossierDetails.ts
COPY --chown=node:node Studio/src/network/model.ts /repo/Studio/src/network/model.ts
COPY --chown=node:node Studio/src/network/physical.ts /repo/Studio/src/network/physical.ts
COPY --chown=node:node Studio/src/network/monitoring.ts /repo/Studio/src/network/monitoring.ts
COPY --chown=node:node Deployment/platform-entry.mjs /repo/platform-entry.mjs
USER node
ENTRYPOINT ["node", "/repo/platform-entry.mjs"]
