<?php

use Illuminate\Support\Facades\Schedule;

Schedule::command('reminders:burial')->dailyAt('08:00');
Schedule::command('reminders:installment')->dailyAt('08:00');
Schedule::command('reminders:renewal')->monthlyOn(1, '08:30');
Schedule::command('reminders:contract-term')->dailyAt('09:00');
