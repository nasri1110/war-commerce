FROM nginx:1.27-alpine

# Config dibakar ke image, bukan bind mount file tunggal. Di Docker
# Desktop/WSL, bind mount satu file bisa basi setelah git pull mengganti
# file config: container gagal start dengan "no such file or directory"
# saat mount /etc/nginx/conf.d/default.conf. Dengan COPY, perubahan
# config cukup memicu rebuild image lewat docker compose up --build.
COPY nginx.conf /etc/nginx/nginx.conf
COPY default.conf /etc/nginx/conf.d/default.conf
