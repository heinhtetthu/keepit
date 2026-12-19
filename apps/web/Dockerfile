# Build from the repo root: docker build -f apps/web/Dockerfile .
FROM node:22-alpine AS builder
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web
# Settings > General > About shows the release history from the changelog.
COPY CHANGELOG.md ./
RUN pnpm install --frozen-lockfile --filter web... && pnpm --filter web build

FROM nginx:alpine
COPY --from=builder /repo/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/security-headers.conf /etc/nginx/security-headers.conf
COPY apps/web/api-proxy.conf /etc/nginx/api-proxy.conf
COPY --chmod=755 apps/web/trusted-proxies.sh /docker-entrypoint.d/40-keepit-trusted-proxies.sh
RUN sed -i 's@^pid .*;@pid /tmp/nginx.pid;@; /^user /d' /etc/nginx/nginx.conf \
    && : > /etc/nginx/trusted-proxies.conf \
    && chown -R nginx:nginx /var/cache/nginx /etc/nginx
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:8080/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
