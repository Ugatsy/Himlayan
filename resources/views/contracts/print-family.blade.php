<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>MTO.F.004 - Cemetery Lot Rental Contract (Family)</title>
<style>
    @page { size: letter portrait; margin: 18mm 15mm 15mm 15mm; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Times New Roman', Times, Georgia, serif; font-size: 10pt; color: #000; line-height: 1.4; }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .small { font-size: 9pt; }
    .doc-code { font-size: 9pt; }
    .title { font-size: 11pt; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5pt; margin-top: 10pt; }
    .addressee { margin-top: 10pt; line-height: 1.5; }
    .body-text { margin-top: 8pt; text-align: justify; line-height: 1.5; }
    .condition { margin-top: 3pt; text-align: justify; }
    .checkbox { font-family: monospace; }
    table.deceased { width: 100%; margin-top: 6pt; border-collapse: collapse; }
    table.deceased td { padding: 1pt 0; vertical-align: top; }
    .lessee-block { margin-top: 8pt; line-height: 1.5; }
    .sig-block { margin-top: 10pt; width: 100%; border-collapse: collapse; }
    .sig-block td { width: 50%; vertical-align: top; padding: 2pt; }
    .sig-line { margin-top: 20pt; border-top: 1px solid #000; width: 80%; }
    .collection { margin-top: 6pt; line-height: 1.5; }
    .dotted { border-bottom: 1px dotted #000; display: inline-block; min-width: 120pt; }
    .dotted-short { border-bottom: 1px dotted #000; display: inline-block; min-width: 80pt; }
    .footer { font-size: 8pt; margin-top: 12pt; line-height: 1.3; }
    /* Times New Roman resolves to a base-14 DomPDF font with no U+20B1 glyph,
       so the peso sign would print blank. DomPDF has no per-glyph fallback;
       pin money runs to DejaVu Serif, which is bundled and covers it. */
    .money { font-family: "DejaVu Serif", serif; }
</style>
</head>
<body>

<div class="center">
    <div class="small">Republic of the Philippines</div>
    <div class="small">Province of Nueva Vizcaya</div>
    <div class="small bold">MUNICIPALITY OF SOLANO</div>
    <div class="small">National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</div>
    <div class="small bold" style="margin-top:3pt;">MUNICIPAL TREASURER'S OFFICE</div>
    <div class="doc-code" style="margin-top:4pt;">Document Code: MTO.F.004</div>
    <div class="doc-code">Control Number: {{ $contract->contract_date ? $contract->contract_date->format('Y') : date('Y') }}-______</div>
</div>

<div class="title">APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT</div>

<div class="addressee">
    <div class="bold">ATTY. PHILIP A. DACAYO</div>
    <div>Municipal Mayor</div>
    <div>Solano, Nueva Vizcaya</div>
    <div style="margin-top:4pt;">Sir:</div>
</div>

<div class="body-text">
    In&nbsp;&nbsp;accordance&nbsp;&nbsp;with&nbsp;&nbsp;Ordinance No. 190 series of 1997, I am&nbsp;&nbsp;applying&nbsp;&nbsp;to&nbsp;&nbsp;rent&nbsp;&nbsp;a
    <span class="checkbox">[{{ $lotCount == 1 ? ' X ' : '   ' }}]</span> one
    <span class="checkbox">[{{ $lotCount == 2 ? ' X ' : '   ' }}]</span> two
    <span class="checkbox">[{{ $lotCount == 3 ? ' X ' : '   ' }}]</span> three
    <span class="checkbox">[{{ $lotCount == 4 ? ' X ' : '   ' }}]</span> four
    <span class="checkbox">[{{ $lotCount == 5 ? ' X ' : '   ' }}]</span> five
    FL&nbsp;&nbsp;lots&nbsp;&nbsp;&nbsp;in&nbsp;&nbsp;&nbsp;the&nbsp;&nbsp;&nbsp;Solano&nbsp;&nbsp;Municipal&nbsp;&nbsp;Cemetery&nbsp;&nbsp;at&nbsp;&nbsp;
    Barangay Roxas, Solano, Nueva Vizcaya, subject to the following conditions and agreements:
</div>

<div class="condition">
    1. The dimension of&nbsp;&nbsp;lot&nbsp;&nbsp;is&nbsp;&nbsp;<span class="dotted-short">{{ $contract->lot_area ? number_format((float)$contract->lot_area, 2) . ' sq m' : ($contract->dimension ?? '________') }}</span>
    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
    Location:&nbsp;<span class="dotted">{{ $contract->location ?? '' }}</span>
</div>

<div class="condition">
    2.&nbsp;&nbsp;The&nbsp;&nbsp;&nbsp;rental&nbsp;&nbsp;&nbsp;of&nbsp;&nbsp;<span class="dotted-short money">{{ $perLotRate }}</span>&nbsp;&nbsp;per&nbsp;&nbsp;lot&nbsp;&nbsp;is&nbsp;&nbsp;for&nbsp;&nbsp;the&nbsp;&nbsp;duration&nbsp;&nbsp;of&nbsp;&nbsp;TEN&nbsp;&nbsp;(10)&nbsp;&nbsp;YEARS&nbsp;&nbsp;and&nbsp;&nbsp;renewable&nbsp;&nbsp;
</div>
<div class="condition" style="margin-left:12pt;">every ten (10) years.</div>

<div class="condition">
    3. The rental shall commence on&nbsp;&nbsp;<span class="dotted-short">{{ $contract->commencement_date ? $contract->commencement_date->format('Y') : '________' }}</span>&nbsp;&nbsp;and due on&nbsp;&nbsp;<span class="dotted-short">{{ $contract->expiration_date ? $contract->expiration_date->format('Y') : '________' }}</span>
</div>

<table class="deceased">
    <tr>
        <td style="width:32%;">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Name of&nbsp;&nbsp;Deceased:</td>
        <td style="width:68%;">New:&nbsp;<span class="dotted">{{ $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? '' }}</span></td>
    </tr>
    <tr>
        <td></td>
        <td>Old&nbsp; :&nbsp;<span class="dotted">{{ $contract->deceased_name_old ?? '' }}</span></td>
    </tr>
    <tr>
        <td>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Died on :</td>
        <td>New:&nbsp;<span class="dotted-short">{{ ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new) ? ($contract->deceasedRecord?->date_of_death ?? $contract->died_on_new)->format('m/d/Y') : '' }}</span></td>
    </tr>
    <tr>
        <td></td>
        <td>Old&nbsp; :&nbsp;<span class="dotted-short">{{ $contract->died_on_old ? $contract->died_on_old->format('m/d/Y') : '' }}</span></td>
    </tr>
    <tr>
        <td>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Remarks:&nbsp;</td>
        <td>
            <span class="checkbox">[{{ $contract->contract_type !== 'renewal' ? ' X ' : ' - ' }}]</span>&nbsp;New&nbsp;&nbsp;&nbsp;
            <span class="checkbox">[{{ $contract->contract_type === 'renewal' ? ' X ' : '   ' }}]</span>&nbsp;Renewal
        </td>
    </tr>
</table>

<div class="condition">
    4. If the&nbsp;&nbsp;rental&nbsp;&nbsp;is&nbsp;&nbsp;not&nbsp;&nbsp;&nbsp;renewed,&nbsp;&nbsp;the&nbsp;&nbsp;lot&nbsp;&nbsp;will&nbsp;&nbsp;be&nbsp;&nbsp;considered&nbsp;&nbsp;abandoned&nbsp;&nbsp;and&nbsp;&nbsp;will&nbsp;&nbsp;be&nbsp;&nbsp;awarded&nbsp;&nbsp;to&nbsp;&nbsp;new
</div>
<div class="condition" style="margin-left:12pt;">applicant.</div>

<div class="condition">5. The burial lot remains the property of the Municipal Government of Solano.</div>

<div class="condition">
    6. No&nbsp;&nbsp;construction&nbsp;/&nbsp;improvement&nbsp;&nbsp;can&nbsp;&nbsp;be&nbsp;&nbsp;made&nbsp;&nbsp;without&nbsp;&nbsp;&nbsp;clearance&nbsp;/&nbsp;permit&nbsp;&nbsp;from&nbsp;&nbsp;&nbsp;the&nbsp;&nbsp;Municipal&nbsp;&nbsp;
</div>
<div class="condition" style="margin-left:12pt;">Government of Solano.</div>

<div class="condition">
    7. Any&nbsp;&nbsp;&nbsp;and&nbsp;&nbsp;&nbsp;all&nbsp;&nbsp;&nbsp;constructions&nbsp;&nbsp;shall&nbsp;&nbsp;be&nbsp;&nbsp;approved&nbsp;&nbsp;by&nbsp;&nbsp;the&nbsp;&nbsp;Engineering&nbsp;&nbsp;Office&nbsp;&nbsp;&nbsp;to&nbsp;&nbsp;conform&nbsp;&nbsp;to&nbsp;&nbsp;the&nbsp;&nbsp;
</div>
<div class="condition" style="margin-left:12pt;">approved design and specifications of the Municipal Cemetery.</div>

<div class="body-text" style="margin-top:6pt;">
    The terms and conditions as stated above is understood and accepted.
</div>

<div class="lessee-block" style="margin-top:10pt;">
    <div>Lessee&nbsp;&nbsp;<span class="dotted">{{ $contract->client->full_name ?? '' }}</span></div>
    <div style="margin-top:3pt;">Address:&nbsp;&nbsp;{{ $barangay }}&nbsp;&nbsp;&nbsp;{{ $municipality }}&nbsp;&nbsp;&nbsp;{{ $province }}</div>
</div>

<table class="sig-block" style="margin-top:14pt;">
    <tr>
        <td>
            <div>Prepared by:</div>
            <div class="sig-line"></div>
            <div class="bold" style="margin-top:3pt;">{{ $preparedByName }}</div>
            <div>{{ $preparedByPosition }}</div>
        </td>
        <td></td>
    </tr>
</table>

<div class="collection" style="margin-top:8pt;">
    <div>Collected by:&nbsp;&nbsp;<span class="dotted">{{ $contract->collected_by ?? '' }}</span>&nbsp;,&nbsp;<span class="dotted-short">{{ $collectedByPosition ?? '' }}</span></div>
    <div style="margin-top:2pt;">Amount Paid:&nbsp;&nbsp;<span class="dotted-short money">{{ $contract->amount_paid ? \App\Support\Money::format($contract->amount_paid) : '' }}</span></div>
    <div style="margin-top:2pt;">OR No. :&nbsp;&nbsp;<span class="dotted">{{ $contract->or_number ?? '' }}</span></div>
    <div style="margin-top:2pt;">Date Paid :&nbsp;&nbsp;<span class="dotted-short">{{ $contract->date_paid ? $contract->date_paid->format('m/d/Y') : '' }}</span></div>
</div>

<table class="sig-block" style="margin-top:14pt;">
    <tr>
        <td>
            <div class="bold">Recommending Approval:</div>
            <div class="sig-line"></div>
            <div class="bold" style="margin-top:3pt;">ROGELIO A. BALANGATAN</div>
            <div>Acting Municipal Treasurer</div>
        </td>
        <td>
            <div class="bold">Approved by:</div>
            <div class="sig-line"></div>
            <div class="bold" style="margin-top:3pt;">ATTY. PHILIP A. DACAYO</div>
            <div>Municipal Mayor</div>
        </td>
    </tr>
</table>

<div class="footer">
    Mobile Number: 0953-372-1328 / 0955-920-8671&nbsp;&nbsp;|&nbsp;&nbsp;Email Address: mto.solano@yahoo.com&nbsp;&nbsp;|&nbsp;&nbsp;Website: solano.gov.ph
    <br>LGU Facebook Page: Facebook.com/OfficialLguSolanoFanpage&nbsp;&nbsp;|&nbsp;&nbsp;Office Facebook Page: Facebook.com/lguSolanoOfficialPage
</div>

</body>
</html>
