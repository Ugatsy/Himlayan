<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
<title>MTO.F.004 — {{ $contract->contract_number ?? '' }}</title>
<style>
    @page { size: 8.5in 13in; margin: 0.5in 0.5in 1in 0.5in; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Times New Roman', Georgia, serif; color: #1f2d5c; font-size: 11.5pt; line-height: 1.35; }
    @media screen { body { padding: 0.5in 0.5in 1in 0.5in; } }
    .off { text-align: center; font-size: 14pt; border-bottom: 2px solid #1f2d5c; padding-bottom: 5px; margin: 8px 0 3px; }
    .meta { text-align: right; font-size: 9.5pt; margin-bottom: 4px; }
    .meta b { color: #111; }
    .ttl { text-align: center; font-weight: bold; font-size: 13.5pt; margin: 12px 0; text-transform: uppercase; letter-spacing: .5px; }
    .f { font-weight: bold; color: #111; }
    .cb { font-family: 'Courier New', monospace; font-weight: bold; }
    .j { text-align: justify; }
    .sig { margin-top: 18px; }
    .sig .nm { font-weight: bold; text-transform: uppercase; margin-bottom: 0; }
    .sig .ps { margin-top: 0; }
    .ft { margin-top: 24px; border-top: 1px solid #999; padding-top: 5px; font-size: 8.5pt; color: #333; }
    .ft table { width: 100%; border-collapse: collapse; }
    .ft td { vertical-align: middle; }
</style>
</head>
<body>
@php
function imgDataUri(string $r):string{$p=public_path($r);if(!file_exists($p))return'';return'data:'.mime_content_type($p).';base64,'.base64_encode(file_get_contents($p));}
@endphp

<table style="width:100%;border-collapse:collapse;margin-bottom:2px">
<tr>
<td style="width:170px;vertical-align:middle;padding:0;text-align:center;white-space:nowrap">
<img style="height:86px;width:auto;vertical-align:middle" src="{{ imgDataUri('images/letterhead/solano-seal.png') }}" alt="">
<img style="height:80px;width:auto;vertical-align:middle;margin-left:4px" src="{{ imgDataUri('images/letterhead/seal-of-good-local-governance.png') }}" alt="">
</td>
<td style="vertical-align:middle;padding:0;text-align:center">
<p style="margin:0;font-size:10pt;line-height:1.2">Republic of the Philippines</p>
<p style="margin:0;font-size:10pt;line-height:1.2">Province of Nueva Vizcaya</p>
<h1 style="font-size:15pt;margin:2px 0;letter-spacing:.5px">MUNICIPALITY OF SOLANO</h1>
<p style="margin:0;font-size:10pt;line-height:1.2">National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</p>
</td>
<td style="width:130px;vertical-align:middle;padding:0;text-align:right;white-space:nowrap">
<img style="height:56px;width:auto;vertical-align:middle" src="{{ imgDataUri('images/letterhead/bagong-pilipinas.png') }}" alt="">
<img style="height:56px;width:auto;vertical-align:middle;margin-left:6px" src="{{ imgDataUri('images/letterhead/iso9001-tuvnord.png') }}" alt="">
</td>
</tr>
</table>

<div class="off">MUNICIPAL TREASURER'S OFFICE</div>
<div class="meta">Document Code: <b>MTO.F.004</b><br>Control Number: <b>{{ $contract->contract_date ? $contract->contract_date->format('Y') : date('Y') }}-______</b></div>

<div class="ttl">APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT</div>

<p>{{ $contract->contract_date ? $contract->contract_date->format('F j, Y') : '_______________' }}</p>

<p style="font-weight:bold;margin-bottom:0">{{ strtoupper(config('officials.mayor')) }}</p>
<p style="margin-top:0">{{ config('officials.mayor_title') }}<br>Solano, Nueva Vizcaya</p>

<p>Sir:</p>

<p class="j">In&nbsp;&nbsp;accordance&nbsp;&nbsp;with&nbsp;&nbsp;Ordinance No. 190 series of 1997, I am&nbsp;&nbsp;applying&nbsp;&nbsp;to&nbsp;&nbsp;rent&nbsp;&nbsp;a [<span class="cb">{{ $lotCount == 1 ? ' X ' : '   ' }}</span>] one [<span class="cb">{{ $lotCount == 2 ? ' X ' : '   ' }}</span>] two [<span class="cb">{{ $lotCount == 3 ? ' X ' : '   ' }}</span>] three [<span class="cb">{{ $lotCount == 4 ? ' X ' : '   ' }}</span>] four [<span class="cb">{{ $lotCount >= 5 ? ' X ' : '   ' }}</span>] five @if($isFamily) FL @endif lots&nbsp;&nbsp;in&nbsp;&nbsp;the&nbsp;&nbsp;Solano&nbsp;&nbsp;Municipal&nbsp;&nbsp;Cemetery&nbsp;&nbsp;at Barangay Roxas, Solano, Nueva Vizcaya, subject to the following conditions and agreements:</p>

@php
$dimText = $isFamily
    ? 'The dimension of lot is&nbsp;&nbsp;<span class="f">' . ($contract->lot_area ? number_format((float)$contract->lot_area, 2).' sq m' : ($contract->dimension ?? '________')) . '</span>.'
    : 'The dimension of one lot/space is 1 x 2 m or 2 sq m.';
@endphp
<p class="j">1. {!! $dimText !!}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Location:&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span class="f">{{ $location ?? $contract->location ?? '' }}</span></p>

<p class="j">2.&nbsp;&nbsp;The&nbsp;&nbsp;rental&nbsp;&nbsp;of&nbsp;&nbsp;@if($isFamily)<span class="f">{{ $perLotRate }}</span>@else<span class="f">P 2,000.00</span>@endif&nbsp;&nbsp;per&nbsp;&nbsp;lot&nbsp;&nbsp;is&nbsp;&nbsp;for&nbsp;&nbsp;the&nbsp;&nbsp;duration&nbsp;&nbsp;of&nbsp;&nbsp;TEN&nbsp;&nbsp;(10)&nbsp;&nbsp;YEARS&nbsp;&nbsp;and&nbsp;&nbsp;renewable&nbsp;&nbsp;every ten (10) years.</p>

<p class="j">3. The rental shall commence on&nbsp;&nbsp;<span class="f">{{ $contract->commencement_date ? $contract->commencement_date->format('Y') : '________' }}</span>&nbsp;&nbsp;and due on&nbsp;&nbsp;<span class="f">{{ $contract->expiration_date ? $contract->expiration_date->format('Y') : '________' }}</span></p>

<table style="width:100%;border-collapse:collapse;margin:0;margin-left:130px">
<tr><td style="width:160px;vertical-align:top;padding:1px 0">Name of Deceased:</td><td style="padding:1px 0"><span class="f">New: {{ $contract->deceased_name_new ?? '' }}</span></td></tr>
<tr><td style="vertical-align:top;padding:1px 0"></td><td style="padding:1px 0"><span class="f">Old : {{ $contract->deceased_name_old ?? '' }}</span></td></tr>
<tr><td style="vertical-align:top;padding:1px 0">Died on :</td><td style="padding:1px 0"><span class="f">New: {{ $contract->died_on_new ? $contract->died_on_new->format('F j, Y') : '' }}</span></td></tr>
<tr><td style="vertical-align:top;padding:1px 0"></td><td style="padding:1px 0"><span class="f">Old : {{ $contract->died_on_old ? $contract->died_on_old->format('F j, Y') : '' }}</span></td></tr>
<tr><td style="vertical-align:top;padding:1px 0">Remarks:</td><td style="padding:1px 0">[<span class="cb">{{ $contract->contract_type !== 'renewal' ? ' X ' : '   ' }}</span>]&nbsp;New&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;[<span class="cb">{{ $contract->contract_type === 'renewal' ? ' X ' : '   ' }}</span>]&nbsp;Renewal</td></tr>
</table>

<p class="j">4.&nbsp;&nbsp;If&nbsp;&nbsp;the&nbsp;&nbsp;rental&nbsp;&nbsp;is&nbsp;&nbsp;not&nbsp;&nbsp;renewed,&nbsp;&nbsp;the&nbsp;&nbsp;lot&nbsp;&nbsp;will&nbsp;&nbsp;be&nbsp;&nbsp;considered&nbsp;&nbsp;abandoned&nbsp;&nbsp;and&nbsp;&nbsp;will&nbsp;&nbsp;be&nbsp;&nbsp;awarded&nbsp;&nbsp;to new applicant.</p>
<p class="j">5.&nbsp;&nbsp;The&nbsp;&nbsp;burial&nbsp;&nbsp;lot&nbsp;&nbsp;remains&nbsp;&nbsp;the&nbsp;&nbsp;property&nbsp;&nbsp;of&nbsp;&nbsp;the&nbsp;&nbsp;Municipal&nbsp;&nbsp;Government&nbsp;&nbsp;of&nbsp;&nbsp;Solano.</p>
<p class="j">6.&nbsp;&nbsp;No&nbsp;&nbsp;construction&nbsp;/&nbsp;improvement&nbsp;&nbsp;can&nbsp;&nbsp;be&nbsp;&nbsp;made&nbsp;&nbsp;without&nbsp;&nbsp;clearance&nbsp;/&nbsp;permit&nbsp;&nbsp;from&nbsp;&nbsp;the&nbsp;&nbsp;Municipal Government of Solano.</p>
<p class="j">7.&nbsp;&nbsp;Any&nbsp;&nbsp;and&nbsp;&nbsp;all&nbsp;&nbsp;constructions&nbsp;&nbsp;shall&nbsp;&nbsp;be&nbsp;&nbsp;approved&nbsp;&nbsp;by&nbsp;&nbsp;the&nbsp;&nbsp;Engineering&nbsp;&nbsp;Office&nbsp;&nbsp;to&nbsp;&nbsp;conform&nbsp;&nbsp;to&nbsp;&nbsp;the&nbsp;&nbsp;approved design and specifications of the Municipal Cemetery</p>

<p class="j" style="margin-top:6px">The&nbsp;&nbsp;terms&nbsp;&nbsp;and&nbsp;&nbsp;conditions&nbsp;&nbsp;as&nbsp;&nbsp;stated&nbsp;&nbsp;above&nbsp;&nbsp;is&nbsp;&nbsp;understood&nbsp;&nbsp;and&nbsp;&nbsp;accepted.</p>

<div class="sig">
<p class="nm">{{ strtoupper($contract->client->full_name ?? '') }}</p>
<p>Lessee Address: {{ $barangay }}&nbsp;&nbsp;{{ $municipality }}&nbsp;&nbsp;{{ $province }}</p>
</div>

<p style="margin-top:14px">Prepared by:</p>
<p class="nm" style="margin-bottom:0">{{ strtoupper($preparedByName) }}</p>
<p class="ps">{{ $preparedByPosition }}</p>

<p>Collected by: <span class="f">{{ $contract->collected_by ?? '' }}</span>, {{ $collectedByPosition ?? '' }}</p>
<p>Amount Paid: <span class="f">{{ $contract->amount_paid ? 'P'.number_format((float)$contract->amount_paid, 2) : '' }}</span></p>
<p>OR No.: <span class="f">{{ $contract->or_number ?? '' }}</span></p>
<p>Date Paid : <span class="f">{{ $contract->date_paid ? $contract->date_paid->format('F j, Y') : '' }}</span></p>

<p>Recommending Approval:</p>
<p class="nm" style="margin-top:30px">{{ strtoupper(config('officials.treasurer')) }}</p>
<p class="ps">{{ config('officials.treasurer_title') }}</p>
<br>
<p>Approved by:</p>
<p class="nm" style="margin-top:30px">{{ strtoupper(config('officials.mayor')) }}</p>
<p class="ps">{{ config('officials.mayor_title') }}</p>

<div class="ft"><table><tr>
<td style="width:110px;padding-right:8px;vertical-align:middle"><img style="height:28px;width:auto" src="{{ imgDataUri('images/letterhead/onesolano-footer-banner.png') }}" alt="oneSolano"></td>
<td style="vertical-align:middle"><b>Mobile Number:</b> 0953-372-1328 / 0955-920-8671&nbsp;&nbsp;|&nbsp;&nbsp;<b>Email Address:</b> mto.solano@yahoo.com&nbsp;&nbsp;|&nbsp;&nbsp;<b>Website:</b> solano.gov.ph<br><b>LGU Facebook Page:</b> facebook.com/OfficialLguSolanoFanpage&nbsp;&nbsp;|&nbsp;&nbsp;<b>Office Facebook Page:</b> facebook.com/LguSolanoOfficialPage</td>
</tr></table></div>

</body>
</html>
