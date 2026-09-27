<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SMTP Test</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #dcfce7; color: #166534; border: 1px solid #bbf7d0; border-radius: 999px; font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 6px 12px;">
                                Mail configuration test
                            </span>
                            <h1 style="font-size: 24px; color: #0f172a; margin: 20px 0 8px 0;">
                                Test email
                            </h1>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 8px 0;">
                                This is a test email from Himlayan Cemetery Management System.
                            </p>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 20px 0;">
                                <strong>If you're reading this, your mail config is working.</strong>
                            </p>
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; color: #334155;">
                                <tr>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; width: 40%;"><strong>Mailer</strong></td>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">{{ $config['mailer'] ?? '—' }}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;"><strong>Host</strong></td>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">{{ $config['host'] ?? '—' }}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;"><strong>Port</strong></td>
                                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">{{ $config['port'] ?? '—' }}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 14px;"><strong>From</strong></td>
                                    <td style="padding: 10px 14px;">{{ $config['from'] ?? '—' }}</td>
                                </tr>
                            </table>
                            <p style="font-size: 13px; color: #64748b; line-height: 1.6; margin: 16px 0 0 0;">
                                Sent: {{ $config['timestamp'] ?? '' }} &middot; {{ $config['app_url'] ?? '' }}
                            </p>
                            <p style="font-size: 14px; color: #64748b; line-height: 1.6; margin: 0 0 24px 0;">
                                You can re-send this any time with
                                <code style="background-color: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 4px; padding: 1px 6px;">php artisan mail:test {{ $toEmail }}</code>
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 0 40px 32px 40px;">
                            <p style="font-size: 12px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                Himlayan Memorial Park &middot; Solano, Nueva Vizcaya
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
