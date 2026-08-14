#!/bin/sh
set -eu

if [ -z "${API_DOMAIN:-}" ] || [ -z "${RELEASE_DOMAIN:-}" ]; then
  echo "ERROR: API_DOMAIN and RELEASE_DOMAIN must be set" >&2
  exit 1
fi

caddyfile=/etc/caddy/Caddyfile

cat >"$caddyfile" <<EOF
${API_DOMAIN} {
  encode zstd gzip
  reverse_proxy backend:3000
}

${RELEASE_DOMAIN} {
  root * /srv/releases
  encode zstd gzip
  file_server
  header {
    X-Content-Type-Options nosniff
    Cache-Control "public, max-age=3600"
  }
}
EOF

if [ -n "${PUBLIC_DOMAIN:-}" ]; then
  cat >>"$caddyfile" <<EOF

${PUBLIC_DOMAIN} {
  encode zstd gzip
  header {
    Cache-Control "no-store"
    Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    Referrer-Policy "no-referrer"
    X-Content-Type-Options "nosniff"
    X-Frame-Options "DENY"
  }

  handle_path /api/* {
    reverse_proxy backend:3000
  }

  handle {
    root * /srv/web
    try_files {path} /index.html
    file_server
  }
}
EOF
else
  echo "WARN: PUBLIC_DOMAIN is not set; play landing page is disabled" >&2
fi

exec caddy run --config "$caddyfile" --adapter caddyfile
