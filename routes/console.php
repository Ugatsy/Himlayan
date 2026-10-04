<?php

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Schedule::call(fn () => Artisan::call('reminders:installment'))
    ->dailyAt('08:00')
    ->description('reminders:installment');

Schedule::call(fn () => Artisan::call('reminders:renewal'))
    ->dailyAt('08:30')
    ->description('reminders:renewal');

Schedule::call(fn () => Artisan::call('reminders:contract-term'))
    ->dailyAt('09:00')
    ->description('reminders:contract-term');
