Dear {{ $clientName }},

{{ $headline }}

{{ $intro }}

Contract Number: {{ $contractNumber }}
Client: {{ $clientName }}
@if ($plotLabel)
Plot / Lot: {{ $plotLabel }}
@endif
@if ($termLabel)
Contract Term: {{ $termLabel }}
@endif

The official document is attached to this email as a PDF file: {{ $attachmentName }}.
Please keep a copy for your records.

If you have any questions about your {{ $actionLabel }}, please contact the Himlayan
Cemetery Management office. If you were not expecting this email, you may safely
ignore it.
