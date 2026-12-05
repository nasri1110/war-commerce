FROM php:8.4-fpm-alpine AS base

RUN apk update && apk add --no-cache \
    bash \
    git \
    curl \
    libpng-dev \
    libjpeg-turbo-dev \
    freetype-dev \
    libzip-dev \
    libxml2-dev \
    oniguruma-dev \
    icu-dev \
    postgresql-dev \
    postgresql-client \
    shadow \
    $PHPIZE_DEPS

RUN docker-php-ext-configure gd --with-freetype --with-jpeg \
    && docker-php-ext-install -j$(nproc) \
        pdo_pgsql \
        pgsql \
        mbstring \
        exif \
        pcntl \
        bcmath \
        gd \
        zip \
        intl \
        opcache

RUN pecl install redis \
    && docker-php-ext-enable redis \
    && apk del $PHPIZE_DEPS

COPY --from=composer:2.8 /usr/bin/composer /usr/bin/composer
COPY ./docker/backend/php.ini /usr/local/etc/php/conf.d/99-custom.ini
COPY ./docker/backend/www.conf /usr/local/etc/php-fpm.d/zz-war-tuning.conf

WORKDIR /var/www

FROM base AS dev
RUN usermod -u 1000 www-data && groupmod -g 1000 www-data
RUN chown -R www-data:www-data /var/www
USER www-data
EXPOSE 9000
CMD ["php-fpm"]

FROM base AS prod
COPY ./backend /var/www
RUN composer install --no-dev --optimize-autoloader --no-interaction \
    && php artisan storage:link \
    && chown -R www-data:www-data /var/www/storage /var/www/bootstrap/cache
USER www-data
EXPOSE 9000
CMD ["php-fpm"]
