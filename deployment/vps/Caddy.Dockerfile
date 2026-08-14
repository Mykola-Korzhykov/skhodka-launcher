FROM node:22-alpine AS web-build
WORKDIR /app
COPY web ./web
COPY launcher/public/assets/logo.png ./launcher/public/assets/logo.png
RUN node web/scripts/build.mjs

FROM caddy:2-alpine
COPY --from=web-build /app/web/dist /srv/web
COPY deployment/vps/render-caddyfile.sh /usr/local/bin/render-caddyfile.sh
RUN chmod +x /usr/local/bin/render-caddyfile.sh
ENTRYPOINT ["/usr/local/bin/render-caddyfile.sh"]
