#!/bin/sh
set -e

# Generate .env from container environment variables if .env is missing
if [ ! -f /var/www/html/.env ]; then
    echo "[entrypoint] .env not found — generating from environment..."
    cat > /var/www/html/.env <<EOF
APP_NAME="${APP_NAME:-Laravel}"
APP_ENV="${APP_ENV:-production}"
APP_KEY="${APP_KEY:-}"
APP_DEBUG="${APP_DEBUG:-false}"
APP_URL="${APP_URL:-http://localhost}"
APP_LOCALE="${APP_LOCALE:-en}"
APP_FALLBACK_LOCALE="${APP_FALLBACK_LOCALE:-en}"
APP_FAKER_LOCALE="${APP_FAKER_LOCALE:-en_US}"
APP_MAINTENANCE_DRIVER="${APP_MAINTENANCE_DRIVER:-file}"
BCRYPT_ROUNDS="${BCRYPT_ROUNDS:-12}"
LOG_CHANNEL="${LOG_CHANNEL:-stack}"
LOG_STACK="${LOG_STACK:-single}"
LOG_LEVEL="${LOG_LEVEL:-debug}"
DB_CONNECTION="${DB_CONNECTION:-sqlite}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_DATABASE="${DB_DATABASE:-/var/www/html/database/database.sqlite}"
DB_USERNAME="${DB_USERNAME:-}"
DB_PASSWORD="${DB_PASSWORD:-}"
SESSION_DRIVER="${SESSION_DRIVER:-database}"
SESSION_LIFETIME="${SESSION_LIFETIME:-120}"
SESSION_ENCRYPT="${SESSION_ENCRYPT:-false}"
SESSION_PATH="${SESSION_PATH:-/}"
SESSION_DOMAIN="${SESSION_DOMAIN:-null}"
SESSION_SECURE_COOKIE="${SESSION_SECURE_COOKIE:-}"
BROADCAST_CONNECTION="${BROADCAST_CONNECTION:-log}"
FILESYSTEM_DISK="${FILESYSTEM_DISK:-local}"
QUEUE_CONNECTION="${QUEUE_CONNECTION:-database}"
CACHE_STORE="${CACHE_STORE:-database}"
REDIS_HOST="${REDIS_HOST:-127.0.0.1}"
REDIS_PASSWORD="${REDIS_PASSWORD:-null}"
REDIS_PORT="${REDIS_PORT:-6379}"
MAIL_MAILER="${MAIL_MAILER:-log}"
MAIL_HOST="${MAIL_HOST:-127.0.0.1}"
MAIL_PORT="${MAIL_PORT:-2525}"
MAIL_USERNAME="${MAIL_USERNAME:-null}"
MAIL_PASSWORD="${MAIL_PASSWORD:-null}"
MAIL_FROM_ADDRESS="${MAIL_FROM_ADDRESS:-hello@example.com}"
MAIL_FROM_NAME="${MAIL_FROM_NAME:-\${APP_NAME}}"
GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-}"
GOOGLE_CLIENT_SECRET="${GOOGLE_CLIENT_SECRET:-}"
GOOGLE_REDIRECT_URI="${GOOGLE_REDIRECT_URI:-\${APP_URL}/auth/google/callback}"
TRUSTED_PROXIES="${TRUSTED_PROXIES:-}"
VITE_APP_NAME="${APP_NAME:-Laravel}"
INERTIA_SSR_ENABLED="${INERTIA_SSR_ENABLED:-true}"
INERTIA_SSR_URL="${INERTIA_SSR_URL:-http://127.0.0.1:13714}"
EOF
    chown www-data:www-data /var/www/html/.env
    echo "[entrypoint] .env generated."
fi

# Backfill keys introduced after an older .env was generated so previously
# deployed instances pick them up (container env still wins when set).
for KEY in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REDIRECT_URI TRUSTED_PROXIES INERTIA_SSR_ENABLED INERTIA_SSR_URL; do
    if ! grep -q "^${KEY}=" /var/www/html/.env; then
        VAL=$(printenv "$KEY" 2>/dev/null || true)
        echo "${KEY}=${VAL}" >> /var/www/html/.env
        echo "[entrypoint] Added missing ${KEY} to .env."
    fi
done

echo "[entrypoint] Generating APP_KEY if missing..."
if [ -z "$APP_KEY" ] || [ "$APP_KEY" = "base64:" ]; then
    php /var/www/html/artisan key:generate --force --quiet
fi

DB_CONNECTION="${DB_CONNECTION:-sqlite}"

# PostgreSQL: wait for the server to accept connections before migrating.
if [ "$DB_CONNECTION" = "pgsql" ]; then
    PG_HOST="${DB_HOST:-db}"
    PG_PORT="${DB_PORT:-5432}"
    PG_DB="${DB_DATABASE:-laravel}"
    PG_USER="${DB_USERNAME:-laravel}"
    PGPASSWORD="${DB_PASSWORD:-}"

    echo "[entrypoint] Waiting for PostgreSQL at ${PG_HOST}:${PG_PORT} (${PG_DB})..."
    ATTEMPTS=0
    until php /var/www/html/artisan db:show --no-interaction >/dev/null 2>&1 || pg_isready -h "$PG_HOST" -p "$PG_PORT" >/dev/null 2>&1; do
        ATTEMPTS=$((ATTEMPTS + 1))
        if [ "$ATTEMPTS" -ge 60 ]; then
            echo "[entrypoint] PostgreSQL did not become ready in time."
            exit 1
        fi
        sleep 2
    done
    echo "[entrypoint] PostgreSQL is ready."
fi

# SQLite: create and touch the database file if that's the configured driver.
if [ "$DB_CONNECTION" = "sqlite" ]; then
    DB_FILE="${DB_DATABASE:-/var/www/html/database/database.sqlite}"
    mkdir -p "$(dirname "$DB_FILE")"
    touch "$DB_FILE"
    chown -R www-data:www-data "$(dirname "$DB_FILE")"
    chmod 0775 "$(dirname "$DB_FILE")"
    echo "[entrypoint] SQLite DB ready at $DB_FILE"
fi

# NEVER `migrate:fresh` here — it would wipe production data on every deploy.
echo "[entrypoint] Running migrations..."
php /var/www/html/artisan migrate --force --no-interaction

# No seeding here: create the first admin with `php artisan admin:create`
# (see docs/DEPLOY_CHECKLIST.md), then invite everyone else.

echo "[entrypoint] Creating storage link..."
php /var/www/html/artisan storage:link --no-interaction --quiet || true

# Report on the Inertia SSR bridge at boot, so a misconfigured deploy says so in
# the log instead of silently serving an empty client-rendered shell for the body
# while the <head> tags look perfectly healthy. See App\Support\Seo\SsrGateway.
if [ -f /var/www/html/bootstrap/ssr/ssr.js ]; then
    echo "[entrypoint] SSR bundle present; node: $(node --version 2>/dev/null || echo 'MISSING')"
else
    echo "[entrypoint] WARNING: bootstrap/ssr/ssr.js is missing."
    echo "[entrypoint]          Landing-page body copy will NOT be server-rendered."
    echo "[entrypoint]          Head metadata still works; crawlers just see an empty page."
fi

# Caching config in production speeds things up, but env must be resolved first.
if [ "${APP_ENV:-production}" = "production" ]; then
    php /var/www/html/artisan config:cache --no-interaction || true
fi

echo "[entrypoint] Starting supervisord..."
exec /usr/bin/supervisord -c /etc/supervisord.conf
