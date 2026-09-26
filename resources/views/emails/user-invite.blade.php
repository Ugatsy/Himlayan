<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>You've been invited to Himlayan Cemetery Management</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 999px; font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 6px 12px;">
                                Authorized Personnel Only
                            </span>
                            <h1 style="font-size: 24px; color: #0f172a; margin: 20px 0 8px 0;">
                                Hello {{ $user->name }},
                            </h1>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 24px 0;">
                                You've been pre-authorized by an administrator to use the
                                Himlayan Cemetery Management System. Set your password to
                                activate your account.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td align="center" style="padding: 8px 40px 32px 40px;">
                            <a href="{{ $inviteUrl }}"
                               style="display: inline-block; background-color: #0f172a; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: bold; padding: 16px 32px; border-radius: 12px;">
                                Set your password
                            </a>
                            <p style="font-size: 13px; color: #64748b; margin: 20px 0 0 0;">
                                This link expires in {{ $expiresIn }} {{ \Illuminate\Support\Str::plural('hour', $expiresIn) }}.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 24px 40px 32px 40px; border-top: 1px solid #e2e8f0;">
                            <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                If you weren't expecting this, ignore this email. No account
                                will be created without your action.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
