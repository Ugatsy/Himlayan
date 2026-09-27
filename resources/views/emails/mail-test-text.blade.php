Mail configuration test
=======================

This is a test email from Himlayan Cemetery Management System.

If you're reading this, your mail config is working.

Mailer:    {{ $config['mailer'] ?? '—' }}
Host:      {{ $config['host'] ?? '—' }}
Port:      {{ $config['port'] ?? '—' }}
From:      {{ $config['from'] ?? '—' }}

Sent: {{ $config['timestamp'] ?? '' }} · {{ $config['app_url'] ?? '' }}

You can re-send this any time with:
php artisan mail:test {{ $toEmail }}

--
Himlayan Memorial Park · Solano, Nueva Vizcaya
