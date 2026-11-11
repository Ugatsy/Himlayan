Hello {{ $user->name }},

We received a request to reset the password for your Himlayan Cemetery Management account. Open this link to choose a new password:

{{ $resetUrl }}

This link expires in {{ $expiresIn }} {{ \Illuminate\Support\Str::plural('minute', $expiresIn) }}.

If you didn't request a password reset, ignore this email. Your password will not change.
