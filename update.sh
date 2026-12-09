#!/usr/bin/env bash
# WarDrop - update sekali jalan: pull, build, migrate, cache, cek service.
# Pakai: ./update.sh           (tanpa seed)
#        ./update.sh --seed    (sekalian db:seed data demo)
set -e

cd "$(dirname "$0")"

echo "==> [1/6] git pull"
git pull

echo "==> [2/6] docker compose up -d --build"
docker compose up -d --build
# Frontend memakai volume mount: perubahan file (mis. next.config.ts)
# tidak membuat container ter-recreate otomatis, jadi paksa recreate
# agar dev server membaca konfigurasi terbaru.
docker compose up -d --force-recreate frontend
# Backend yang ter-recreate dapat IP baru, jadi nginx harus dibuat ulang
# agar upstream FastCGI tidak menunjuk IP lama (penyebab 502 di semua
# endpoint API). Recreate, bukan restart: di Docker Desktop/WSL, restart
# memakai ulang bind mount lama yang sumbernya bisa hilang setelah
# git pull mengganti file config (error "no such file or directory"
# saat mount /etc/nginx/conf.d/default.conf).
docker compose up -d --force-recreate nginx

echo "==> [3/6] migrate"
docker compose exec backend php artisan migrate --force

echo "==> [4/6] storage:link + cache:clear"
docker compose exec backend php artisan storage:link || true
docker compose exec backend php artisan cache:clear

if [ "$1" = "--seed" ]; then
  echo "==> [5/6] db:seed"
  docker compose exec backend php artisan db:seed --force
else
  echo "==> [5/6] db:seed dilewati (pakai --seed kalau mau)"
fi

echo "==> [6/6] status service"
docker compose ps

echo ""
echo "Selesai. Pastikan worker & scheduler statusnya Up."
echo "Kalau worker tidak Up: docker compose up -d worker scheduler"
