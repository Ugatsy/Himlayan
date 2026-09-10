<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
<title>MTO.F.004 - {{ $contract->contract_number ?? 'Application for Municipal Cemetery Lot Rental Contract' }}</title>
<style>
  @font-face {
    font-family: 'Cambria';
    src: url('public/fonts/cambria.ttf') format('truetype');
    font-weight: normal;
    font-style: normal;
  }
  @font-face {
    font-family: 'Cambria';
    src: url('public/fonts/cambriab.ttf') format('truetype');
    font-weight: bold;
    font-style: normal;
  }
  @font-face {
    font-family: 'Cambria';
    src: url('public/fonts/cambriai.ttf') format('truetype');
    font-weight: normal;
    font-style: italic;
  }
  @font-face {
    font-family: 'Cambria';
    src: url('public/fonts/cambriaz.ttf') format('truetype');
    font-weight: bold;
    font-style: italic;
  }
  @page { size: 8.5in 13in; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: Cambria, "Times New Roman", Georgia, serif;
    color: #000;
    font-size: 12px;
    line-height: 1.15;
  }
  p {
    margin: 0;
    padding: 0;
    line-height: 1.15;
  }
  @media screen {
    body { background: #e5e5e5; padding: 0; }
  }
  @media print {
    body { background: #fff; padding: 0.5in; }
  }
  @media print {
    body { background: #fff; }
  }
  table { border-collapse: collapse; border-spacing: 0; width: 100%; }
  td { padding: 1px 3px; line-height: 1.1; vertical-align: top; }
  .letterhead-table td { vertical-align: middle; padding: 0 4px; }
  .logo-cell {
    width: 70px;
    text-align: center;
  }
  .logo-cell img {
    max-width: 64px;
    max-height: 64px;
    height: auto;
  }
  .agency-cell { text-align: center; }
  .agency-cell .republic { font-size: 12px; }
  .agency-cell .province { font-size: 12px; }
  .agency-cell .municipality { font-size: 17px; font-weight: bold; margin: 2px 0; }
  .agency-cell .address { font-size: 10.5px; }
  .doc-code-table { width: auto; margin-left: auto; margin-top: 6px; font-size: 11px; font-family: Cambria, "Times New Roman", Georgia, serif; }
  .doc-code-table td { padding: 1px 4px; }
  hr.header-rule { border: none; border-top: 2px solid #000; margin: 6px 0 8px; }
  h1.form-title {
    text-align: center;
    font-size: 15px;
    letter-spacing: 0.5px;
    margin: 5px 0 10px;
  }
  .meta-table { margin-bottom: 14px; font-size: 13px; }
  .meta-table td { padding: 0; text-align: left; }
  .body-text { font-size: 13px; line-height: 1.5; margin: 4px 0; }
  .checkbox-table { margin: 10px 0; font-size: 13px; }
  .checkbox-table td { padding: 0 5px 0 0; }
  .box { display: inline-block; font-weight: bold; font-size: 13px; font-family: "Courier New", monospace; }
  ol.terms { font-size: 13px; line-height: 1.2; padding-left: 18px; margin: 4px 0; }
  ol.terms li { margin-bottom: 3px; }
  .detail-table { border-collapse: collapse; margin: 6px 0 6px 22px; font-size: 13px; }
  .detail-table td { padding: 0 8px 0 0; line-height: 1.1; }
  .detail-table td.label { font-style: normal; white-space: nowrap; }
  .detail-table td.tag { font-weight: bold; width: 40px; }
  .fill { font-weight: bold; }
  .accept-text { font-size: 13px; margin: 8px 0 12px; }
  .sig-table { width: 100%; font-size: 13px; margin-top: 10px; }
  .sig-table td { vertical-align: top; padding: 1px 0; }
  .sig-name { font-weight: bold; text-transform: uppercase; }
  .sig-role { margin-top: 0; }
  .payment-table { font-size: 13px; margin: 20px 0; border-collapse: collapse; }
  .payment-table td { padding: 1px 8px 1px 0; }
  .approval-table { width: 100%; font-size: 13px; margin-top: 50px; }
  .approval-table td { width: 50%; vertical-align: top; }
  .approval-label { font-style: italic; }
  .approval-name { font-weight: bold; text-transform: uppercase; display: block; margin-top: 45px; }
  .form-footer { margin-top: 60px; }
  .footer-table { width: 100%; border-collapse: collapse; border-top: 2px solid #f7c600; font-size: 10px; margin-top: 6px; font-family: Cambria, "Times New Roman", Georgia, serif; }
  .footer-table td { padding: 2px 4px; line-height: 1.1; }
  .footer-logo-cell { width: 90px; }
  .footer-logo-cell img { max-width: 80px; max-height: 40px; height: auto; }

</style>
</head>
<body>
@php
function imgDataUri(string $r):string{$p=public_path($r);if(!file_exists($p))return'';return'data:'.mime_content_type($p).';base64,'.base64_encode(file_get_contents($p));}
@endphp

  {{-- LETTERHEAD --}}
  <table class="letterhead-table">
    <tr>
      <td class="logo-cell">
        <img src="{{ imgDataUri('images/letterhead/solano-seal.png') }}" alt="Municipality of Solano Seal">
      </td>
      <td class="logo-cell">
        <img src="{{ imgDataUri('images/letterhead/seal-of-good-local-governance.png') }}" alt="Seal of Good Local Governance">
      </td>
      <td class="agency-cell">
        <p class="republic">Republic of the Philippines</p>
        <p class="province">Province of Nueva Vizcaya</p>
        <p class="municipality">MUNICIPALITY OF SOLANO</p>
        <p class="address">National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</p>
      </td>
      <td class="logo-cell">
        <img src="{{ imgDataUri('images/letterhead/bagong-pilipinas.png') }}" alt="Bagong Pilipinas">
      </td>
      <td class="logo-cell">
        <img src="{{ imgDataUri('images/letterhead/iso9001-tuvnord.png') }}" alt="ISO 9001 TUV NORD">
      </td>
    </tr>
  </table>

  <hr class="header-rule">

  <table class="doc-code-table">
    <tr><td>Document Code:</td><td class="fill">MTO.F.004</td></tr>
    <tr><td>Control Number:</td><td class="fill">{{ $contract->contract_date ? $contract->contract_date->format('Y') : date('Y') }}-______</td></tr>
  </table>

  <h1 class="form-title">APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT</h1>

  <table class="meta-table">
    <tr><td>{{ $contract->contract_date ? $contract->contract_date->format('F j, Y') : '_______________' }}</td></tr>
  </table>

  <p class="body-text">
    <b>{{ strtoupper(config('officials.mayor')) }}</b><br>
    {{ config('officials.mayor_title') }}<br>
    Solano, Nueva Vizcaya
  </p>

  <p style="margin:4px 0;font-size:13px;">Sir:</p>

  @php
    $lotCount = min(5, max(1, (int) ($contract->lot_count ?? 1)));
    $isFamily = $contract->lot_type === 'family';
  @endphp

  <p class="body-text">
    In accordance with Ordinance No. 190 series of 1997, I am applying to rent a
    <span class="box">[{!! $lotCount == 1 ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> one
    <span class="box">[{!! $lotCount == 2 ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> two
    <span class="box">[{!! $lotCount == 3 ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> three
    <span class="box">[{!! $lotCount == 4 ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> four
    <span class="box">[{!! $lotCount >= 5 ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> five
    lots in the Solano Municipal Cemetery at Barangay Roxas, Solano, Nueva Vizcaya, subject to the following conditions and agreements:
  </p>

  @php
    $location = $contract->location ?? $contract->plot?->location
        ?? ($contract->plot ? $contract->plot->section . ' ' . $contract->plot->plot_number : '');
    $preparedByName = $contract->preparedBy?->full_name
        ?? $contract->prepared_by_name
        ?? '';
    $preparedByPosition = $contract->prepared_by_title ?? $contract->preparedBy?->title ?? 'RCC';
    $addressParts = array_map('trim', explode(',', $contract->client?->address ?? ''));
    $barangay = $addressParts[0] ?? '';
    $municipality = $addressParts[1] ?? '';
    $province = $addressParts[2] ?? '';
    $perLotRate = '';
    if ($isFamily && $lotCount > 0 && $contract->total_amount) {
        $perLotRate = 'P ' . number_format((float) $contract->total_amount / $lotCount, 2);
    }
  @endphp

  <ol class="terms">
    <li>
      @if($isFamily)
        The dimension of lot is <span class="fill">{{ $contract->lot_area ? number_format((float)$contract->lot_area, 2).' sq m' : ($contract->dimension ?? '________') }}</span>.
      @else
        The dimension of one lot/space is 1 x 2 m or 2 sq m.
      @endif
      <table class="detail-table">
        <tr><td class="label">Location:</td><td class="fill">{{ $location }}</td></tr>
      </table>
    </li>
    <li>
      The rental of
      @if($isFamily)
        <span class="fill">{{ $perLotRate }}</span>
      @else
        <span class="fill">P 2,000.00</span>
      @endif
      per lot is for the duration of TEN (10) YEARS and renewable every ten (10) years.
    </li>
    <li>
      The rental shall commence on <span class="fill">{{ $contract->commencement_date ? $contract->commencement_date->format('Y') : '________' }}</span> and due on <span class="fill">{{ $contract->expiration_date ? $contract->expiration_date->format('Y') : '________' }}</span>
      <table class="detail-table">
  @if($contract->contract_type === 'renewal' && !empty($contract->deceased_name_new))
  {{-- Renewal with new deceased: show Old/New distinction --}}
  <tr>
    <td class="label" style="width:120px;">Name of Deceased:</td>
    <td class="tag" style="width:35px;">New:</td>
    <td class="fill">{{ $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? '' }}</td>
  </tr>
  <tr>
    <td></td>
    <td class="tag" style="width:35px;">Old:</td>
    <td class="fill" style="padding-left:0;">@php
      if (!empty($existingDeceasedNames)) {
          $names = array_map('trim', $existingDeceasedNames);
          if (count($names) === 1) {
              echo $names[0];
          } else {
              $last = array_pop($names);
              echo implode(', ', $names) . ' and ' . $last;
          }
      } else {
          echo $contract->deceased_name_old ?? '';
      }
    @endphp</td>
  </tr>
  <tr>
    <td class="label" style="width:120px;">Died on:</td>
    <td class="tag" style="width:35px;">New:</td>
    <td class="fill">{{ ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new) ? ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new)->format('F j, Y') : '' }}</td>
  </tr>
  <tr>
    <td></td>
    <td class="tag" style="width:35px;">Old:</td>
    <td class="fill" style="padding-left:0;">{{ $latestExistingDeathDate ? $latestExistingDeathDate->format('F j, Y') : ($contract->died_on_old ? $contract->died_on_old->format('F j, Y') : '') }}</td>
  </tr>
  @else
  {{-- Renewal-only or new contract: show as clean single entry --}}
  <tr>
    <td class="label" style="width:120px;">Name of Deceased:</td>
    <td class="tag" style="width:35px;">New:</td>
    <td class="fill">{{ $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? '' }}</td>
  </tr>
  <tr>
    <td></td>
    <td class="tag" style="width:35px;">Old:</td>
    <td class="fill" style="padding-left:0;">{{ $contract->deceased_name_old ?? '' }}</td>
  </tr>
  <tr>
    <td class="label" style="width:120px;">Died on:</td>
    <td class="tag" style="width:35px;">New:</td>
    <td class="fill">{{ ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new) ? ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new)->format('F j, Y') : '' }}</td>
  </tr>
  <tr>
    <td></td>
    <td class="tag" style="width:35px;">Old:</td>
    <td class="fill" style="padding-left:0;">{{ $contract->died_on_old ? $contract->died_on_old->format('F j, Y') : '' }}</td>
  </tr>
  @endif
  <tr>
    <td class="label" style="width:120px;">Remarks:</td>
    <td colspan="2">
      <span class="box">[{!! $contract->contract_type !== 'renewal' ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> New &nbsp;&nbsp;&nbsp; <span class="box">[{!! $contract->contract_type === 'renewal' ? '&nbsp;X&nbsp;' : '&nbsp;&nbsp;&nbsp;' !!}]</span> Renewal
    </td>
  </tr>
</table>
    </li>
    <li>If the rental is not renewed, the lot will be considered abandoned and will be awarded to new applicant.</li>
    <li>The burial lot remains the property of the Municipal Government of Solano.</li>
    <li>No construction / improvement can be made without clearance / permit from the Municipal Government of Solano.</li>
    <li>Any and all constructions shall be approved by the Engineering Office to conform to the approved design and specifications of the Municipal Cemetery.</li>
  </ol>

  <p class="accept-text">The terms and conditions as stated above is understood and accepted.</p>

  <table class="sig-table">
    <tr>
      <td>
        <div class="sig-name">{{ strtoupper($contract->client->full_name ?? '') }}</div>
        <div class="sig-role">Lessee</div>
        <div style="margin-top:6px;">
          <span style="display:inline-block; width:70px;">Address:</span>
          <span class="fill">{{ $barangay }}&nbsp;&nbsp;&nbsp;&nbsp;{{ $municipality }}&nbsp;&nbsp;&nbsp;&nbsp;{{ $province }}</span>
        </div>
      </td>
    </tr>
    <tr><td style="padding-top:24px;">Prepared by:</td></tr>
    <tr>
      <td>
        <div class="sig-name" style="margin-top:20px;">{{ strtoupper($preparedByName) }}</div>
        <div class="sig-role">{{ $preparedByPosition }}</div>
      </td>
    </tr>
  </table>

  <table class="payment-table">
    <tr><td>Collected by:</td><td class="fill">{{ $contract->collected_by ?? '' }}{{-- TODO: collected_by_position column does not exist in contracts table --}}</td></tr>
    <tr><td>Amount Paid:</td><td class="fill">{{ $contract->amount_paid ? 'P'.number_format((float)$contract->amount_paid, 2) : '' }}</td></tr>
    <tr><td>OR No.:</td><td class="fill">{{ $contract->or_number ?? '' }}</td></tr>
    <tr><td>Date Paid:</td><td class="fill">{{ $contract->date_paid ? $contract->date_paid->format('F j, Y') : '' }}</td></tr>
  </table>

  <table class="approval-table">
    <tr>
      <td class="approval-label">Recommending Approval:</td>
      <td class="approval-label">Approved by:</td>
    </tr>
    <tr>
      <td>
        <span class="approval-name" id="treasurer-name">{{ strtoupper(config('officials.treasurer')) }}</span>
        <span id="treasurer-title">{{ config('officials.treasurer_title') }}</span>
      </td>
      <td>
        <span class="approval-name" id="mayor-name">{{ strtoupper(config('officials.mayor')) }}</span>
        <span id="mayor-title">{{ config('officials.mayor_title') }}</span>
      </td>
    </tr>
  </table>

  {{-- FOOTER --}}
  <footer class="form-footer">
<table class="footer-table" style="border-collapse: collapse; width: 100%;">
  <tr>
    <td class="footer-logo-cell" rowspan="2" style="vertical-align:middle; padding: 6px 8px; text-align:center;">
      <img src="{{ imgDataUri('images/letterhead/onesolano-footer-banner.png') }}" alt="oneSolano" style="max-width:80px;">
    </td>
    <td style="padding: 6px 8px; vertical-align:middle; font-weight:bold; text-align:right; white-space:nowrap;">Mobile Number:</td>
    <td style="padding: 6px 8px; vertical-align:middle; text-align:left;">0953-372-1326</td>
    <td style="padding: 6px 8px; vertical-align:top; font-size:10px; line-height:1.6; white-space:nowrap;">
      <b>Email Address:</b> mto.solano@yahoo.com
    </td>
    <td style="padding: 6px 8px; vertical-align:top; font-size:10px; line-height:1.6; white-space:nowrap;">
      <b>LGU Facebook Page:</b> Facebook.com/OfficialLguSolanoFanpage
    </td>
  </tr>
  <tr>
    <td></td>
    <td style="padding: 6px 8px; vertical-align:middle; text-align:left;">0955-920-8671</td>
    <td style="padding: 6px 8px; vertical-align:top; font-size:10px; line-height:1.6; white-space:nowrap;">
      <b>Website:</b> solano.gov.ph
    </td>
    <td style="padding: 6px 8px; vertical-align:top; font-size:10px; line-height:1.6; white-space:nowrap;">
      <b>Office Facebook Page:</b> facebook.com/LguSolanoOfficialPage
    </td>
  </tr>
</table>
  </footer>

</body>
</html>
