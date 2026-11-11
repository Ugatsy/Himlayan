<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset your Himlayan password</title>
</head>
{{-- Hex approximations of the public palette in resources/css/app.css (navy / gold / parchment / ink). --}}
<body style="margin: 0; padding: 0; background-color: #f6f3ee; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f6f3ee; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #fdfcfa; border-radius: 16px; overflow: hidden; border: 1px solid #ddd7cc;">
                    <tr>
                        <td style="background-color: #172338; padding: 24px 40px; border-bottom: 2px solid #d4a85a;">
                            <span style="display: block; font-size: 11px; font-weight: bold; letter-spacing: 3px; text-transform: uppercase; color: #d4a85a;">
                                Municipality of Solano
                            </span>
                            <span style="display: block; font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 22px; font-weight: bold; color: #eef1f5; margin-top: 4px;">
                                Himlayan Cemetery
                            </span>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #f6f3ee; color: #9c7a3a; border: 1px solid #ddd7cc; border-radius: 999px; font-size: 10px; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; padding: 6px 14px;">
                                Password Reset
                            </span>
                            <h1 style="font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 26px; color: #262f40; margin: 20px 0 8px 0;">
                                Hello {{ $user->name }},
                            </h1>
                            <p style="font-size: 15px; color: #5d6575; line-height: 1.6; margin: 0 0 24px 0;">
                                We received a request to reset the password for your
                                Himlayan Cemetery Management account. Click the button
                                below to choose a new one.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td align="center" style="padding: 8px 40px 32px 40px;">
                            <a href="{{ $resetUrl }}"
                               style="display: inline-block; background-color: #d4a85a; color: #172338; text-decoration: none; font-size: 15px; font-weight: bold; padding: 16px 36px; border-radius: 999px;">
                                Reset Password
                            </a>
                            <p style="font-size: 13px; color: #5d6575; margin: 20px 0 0 0;">
                                This link expires in {{ $expiresIn }} {{ \Illuminate\Support\Str::plural('minute', $expiresIn) }}.
                            </p>
                            <p style="font-size: 12px; color: #8a909b; line-height: 1.6; margin: 16px 0 0 0; word-break: break-all;">
                                Button not working? Paste this link into your browser:<br>
                                <a href="{{ $resetUrl }}" style="color: #172338;">{{ $resetUrl }}</a>
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 24px 40px 32px 40px; border-top: 1px solid #ddd7cc;">
                            <p style="font-size: 13px; color: #8a909b; line-height: 1.6; margin: 0;">
                                If you didn't request a password reset, ignore this email.
                                Your password will not change.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
