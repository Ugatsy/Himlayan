<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{{ $subjectLine }}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 0;">
        <tr>
            <td align="center">
                <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
                    <tr>
                        <td style="padding: 32px 40px 8px 40px;">
                            <span style="display: inline-block; background-color: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 999px; font-size: 11px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 6px 12px;">
                                {{ config('app.name', 'Himlayan Cemetery Management') }}
                            </span>
                            <h1 style="font-size: 24px; color: #0f172a; margin: 20px 0 8px 0;">
                                Dear {{ $clientName }},
                            </h1>
                            <p style="font-size: 17px; font-weight: bold; color: #0f172a; margin: 0 0 12px 0;">
                                {{ $headline }}
                            </p>
                            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 20px 0;">
                                {{ $intro }}
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 0 40px 8px 40px;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; font-size: 14px; color: #334155;">
                                <tr>
                                    <td style="padding: 12px 16px; width: 40%; color: #64748b;">Contract Number</td>
                                    <td style="padding: 12px 16px; font-weight: bold; color: #0f172a;">{{ $contractNumber }}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; color: #64748b;">Client</td>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; font-weight: bold; color: #0f172a;">{{ $clientName }}</td>
                                </tr>
                                @if ($plotLabel)
                                <tr>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; color: #64748b;">Plot / Lot</td>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; font-weight: bold; color: #0f172a;">{{ $plotLabel }}</td>
                                </tr>
                                @endif
                                @if ($termLabel)
                                <tr>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; color: #64748b;">Contract Term</td>
                                    <td style="padding: 12px 16px; border-top: 1px solid #e2e8f0; font-weight: bold; color: #0f172a;">{{ $termLabel }}</td>
                                </tr>
                                @endif
                            </table>
                        </td>
                    </tr>
                    <tr>
                        <td align="center" style="padding: 20px 40px 8px 40px;">
                            <p style="font-size: 13px; color: #475569; line-height: 1.6; margin: 0;">
                                The official document is attached to this email as a PDF file:
                            </p>
                            <p style="font-size: 14px; font-weight: bold; color: #0f172a; margin: 8px 0 0 0;">
                                {{ $attachmentName }}
                            </p>
                            <p style="font-size: 13px; color: #64748b; line-height: 1.6; margin: 8px 0 0 0;">
                                Please keep a copy for your records.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 24px 40px 32px 40px; border-top: 1px solid #e2e8f0; margin-top: 16px;">
                            <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                If you have any questions about your {{ $actionLabel }}, please contact the
                                Himlayan Cemetery Management office. If you were not expecting this
                                email, you may safely ignore it.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
