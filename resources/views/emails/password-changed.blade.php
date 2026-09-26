<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Your password was changed</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #fee2e2; color: #991b1b; border: 1px solid #fecaca; border-radius: 999px; font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 6px 12px;">
                                Security notice
                            </span>
                            <h1 style="font-size: 24px; color: #0f172a; margin: 20px 0 8px 0;">
                                Your password was changed
                            </h1>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 20px 0;">
                                Hello {{ $user->name }}, your password for the Himlayan
                                Cemetery Management System was changed on
                                <strong>{{ now()->format('M j, Y g:i A') }}</strong>.
                            </p>
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; margin: 0 0 20px 0;">
                                <tr>
                                    <td style="padding: 12px 16px; font-size: 13px; color: #64748b;">
                                        IP address
                                    </td>
                                    <td style="padding: 12px 16px; font-size: 13px; color: #0f172a; text-align: right;">
                                        {{ $request->ip() }}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 16px; font-size: 13px; color: #64748b; border-top: 1px solid #e2e8f0;">
                                        Device
                                    </td>
                                    <td style="padding: 12px 16px; font-size: 13px; color: #0f172a; text-align: right; border-top: 1px solid #e2e8f0; word-break: break-all;">
                                        {{ $request->userAgent() }}
                                    </td>
                                </tr>
                            </table>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 24px 0;">
                                If this wasn't you,
                                <a href="{{ \Illuminate\Support\Facades\URL::temporarySignedRoute('secure-account', now()->addHours(24), ['user' => $user->id]) }}" style="color: #b91c1c; font-weight: bold;">
                                    secure your account
                                </a>
                                immediately.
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
