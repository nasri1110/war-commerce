<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('war:expire-orders')->everyMinute()->withoutOverlapping();

Schedule::command('war-events:close-finished')->everyMinute()->withoutOverlapping();

// Record idempotensi checkout hanya disimpan 24 jam untuk retry.
Schedule::command('model:prune', ['--model' => [\App\Models\IdempotencyKey::class]])
    ->daily()
    ->withoutOverlapping();
