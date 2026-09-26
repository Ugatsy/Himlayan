Hello {{ $user->name }},

You've been pre-authorized by an administrator to use the Himlayan Cemetery Management System. Set your password to activate your account:

{{ $inviteUrl }}

This link expires in {{ $expiresIn }} {{ \Illuminate\Support\Str::plural('hour', $expiresIn) }}.

If you weren't expecting this, ignore this email. No account will be created without your action.
