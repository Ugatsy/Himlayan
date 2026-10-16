# syntax=docker/dockerfile:1

# ---------- Frontend build stage ----------
FROM node:22-alpine AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/app/node_modules/.cache npm install
COPY . .
RUN npm run build

# ---------- PHP runtime stage ----------
FROM php:8.4-fpm-alpine

RUN apk add --no-cache \
        nginx \
        supervisor \
        icu-dev \
        libpng-dev \
        libjpeg-turbo-dev \
        freetype-dev \
        libzip-dev \
        oniguruma-dev \
        sqlite-dev \
        postgresql-dev \
        curl \
        nodejs \
    && docker-php-ext-configure gd --with-freetype --with-jpeg \
    && docker-php-ext-install -j"$(nproc)" \
        pdo_sqlite \
        pdo_pgsql \
        bcmath \
        gd \
        exif \
        intl \
        mbstring \
        opcache \
        pcntl \
        zip \
    && docker-php-ext-enable opcache \
    && apk del --no-cache icu-dev libpng-dev libjpeg-turbo-dev freetype-dev libzip-dev sqlite-dev postgresql-dev \
    && apk add --no-cache \
        icu-libs \
        libpng \
        libjpeg-turbo \
        freetype \
        libzip \
        sqlite-libs \
        postgresql-libs \
        postgresql-client

# Install composer
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

# --- Layer cache: install PHP deps first (changes rarely) ---
COPY composer.json composer.lock ./
RUN --mount=type=cache,target=/tmp/cache \
    composer install --no-dev --no-scripts --no-interaction --optimize-autoloader

# --- Layer cache: copy app source ---
COPY . .

# Build assets from the frontend stage
COPY --from=assets /app/public/build public/build

# The Inertia SSR bundle. Supervisord runs `node bootstrap/ssr/ssr.js` alongside
# PHP-FPM; without it Laravel falls back to the client-rendered shell (every page
# still works, crawlers just see no body copy). See App\Support\Seo\SsrGateway.
#
# No node_modules is copied: the bundle is built with `ssr.noExternal`, so it
# is self-contained and its only imports are Node built-ins. Copying a pruned
# node_modules in was what made the bridge break — the bundle reached for
# `laravel-vite-plugin/inertia-helpers`, a devDependency, which `npm prune
# --omit=dev` had deleted, and the process died at startup with
# ERR_MODULE_NOT_FOUND while the site carried on serving a healthy-looking head.
COPY --from=assets /app/bootstrap/ssr ./bootstrap/ssr

# Runtime config: nginx, php-fpm pool, supervisord, PHP overrides
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/php-fpm.conf /usr/local/etc/php-fpm.d/zz-render.conf
COPY deploy/php-upload.ini /usr/local/etc/php/conf.d/upload-limits.ini
COPY deploy/supervisord.conf /etc/supervisord.conf
COPY deploy/entrypoint.sh /usr/local/bin/entrypoint

RUN chmod +x /usr/local/bin/entrypoint \
    && mkdir -p /var/lib/laravel/storage /var/www/html/bootstrap/cache \
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache /var/lib/laravel \
    && ln -s /var/www/html/artisan /usr/local/bin/artisan

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=20s \
    CMD curl -sf http://127.0.0.1:8080/up || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint"]
