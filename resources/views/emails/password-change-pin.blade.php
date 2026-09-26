<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Your password change PIN</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #fef3c7; color: #92400e; border: 1px solid #fde68a; border-radius: 999px; font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 6px 12px;">
                                Confirm your password change
                            </span>
                            <h1 style="font-size: 24px; color: #0f172a; margin: 20px 0 8px 0;">
                                Hello {{ $user->name }},
                            </h1>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 16px 0;">
                                Use this PIN to confirm your password change:
                            </p>
                            <p style="font-size: 32px; font-weight: bold; color: #0f172a; letter-spacing: 8px; text-align: center; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 18px 0; margin: 0 0 16px 0;">
                                {{ $pin }}
                            </p>
                            <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 8px 0;">
                                <strong>Expires in 10 minutes.</strong>
                            </p>
                            <p style="font-size: 13px; color: #64748b; line-height: 1.6; margin: 0 0 8px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px;">
                                Requested from <strong>{{ $ip }}</strong> on {{ $userAgent }}
                            </p>
                            <p style="font-size: 14px; color: #64748b; line-height: 1.6; margin: 0 0 24px 0;">
                                If you didn't request this, ignore this email and consider
                                changing your password.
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
