.PHONY: up down logs migrate seed test lint load-test

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f --tail=100

migrate:
	docker compose exec backend php artisan migrate

seed:
	docker compose exec backend php artisan migrate:fresh --seed

test:
	docker compose exec backend php artisan test

queue-restart:
	docker compose exec worker php artisan queue:restart

load-test:
	k6 run tests/load/war-checkout.js
