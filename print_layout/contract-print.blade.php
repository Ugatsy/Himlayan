{{--
    MTO.F.004 — Application for Municipal Cemetery Lot Rental Contract
    Replicated print layout (individual/single lot version shown here;
    duplicate this file as contract-print-family.blade.php for the
    famlot variant — same shell, extra "plot size / total price" row).

    Drop this file in: resources/views/contracts/print.blade.php
    Route it from ContractController@print, passing a single $contract
    (Eloquent model or array) with the keys used below.

    Print size: 8.5 x 13 in (long/legal bond), per capstone spec.
    Logos: copy the /logos/*.png files into public/images/letterhead/
--}}
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>MTO.F.004 — {{ $contract->control_number ?? '' }}</title>
<style>
    @page { size: 8.5in 13in; margin: 0.5in 0.6in; }
    * { box-sizing: border-box; }
    body {
        font-family: 'Times New Roman', Georgia, serif;
        color: #1f2d5c;
        font-size: 11.5pt;
        line-height: 1.35;
        margin: 0;
    }
    .black { color: #111; }
    .header { display: flex; align-items: center; justify-content: space-between; }
    .header img.seal { height: 68px; }
    .header .center { text-align: center; flex: 1; }
    .header .center h1 { font-size: 15pt; margin: 2px 0; letter-spacing: .5px; }
    .header .center p { margin: 0; font-size: 10pt; }
    .header .right-logos { display: flex; align-items: center; gap: 6px; }
    .header .right-logos img { height: 46px; }
    .office-title {
        text-align: center;
        font-size: 14pt;
        border-bottom: 2px solid #1f2d5c;
        padding-bottom: 6px;
        margin: 10px 0 4px;
    }
    .doc-meta { text-align: right; font-size: 9.5pt; color: #111; margin-bottom: 6px; }
    .doc-meta b { color: #111; }
    .form-title {
        text-align: center;
        font-weight: bold;
        font-size: 13.5pt;
        margin: 14px 0;
    }
    .row { margin: 4px 0; }
    .label-col { display: inline-block; }
    .fill { font-weight: bold; color: #111; }
        /* Times New Roman resolves to a base-14 DomPDF font with no U+20B1
           glyph; pin money runs to DejaVu Serif so the peso sign prints. */
        .money { font-family: "DejaVu Serif", serif; }
    .checkbox { font-weight: bold; }
    table.plain { width: 100%; border-collapse: collapse; margin: 2px 0 10px; }
    table.plain td { vertical-align: top; padding: 1px 4px 1px 0; }
    .signers { margin-top: 22px; }
    .signers .name { font-weight: bold; text-transform: uppercase; margin-bottom: 0; }
    .signers .title { margin-top: 0; }
    .approval { display: flex; justify-content: space-between; margin-top: 26px; }
    .approval .block { width: 45%; }
    footer.pagefoot {
        margin-top: 30px;
        border-top: 1px solid #999;
        padding-top: 6px;
        display: flex;
        align-items: center;
        font-size: 8.5pt;
        color: #333;
        gap: 10px;
    }
    footer.pagefoot img { height: 30px; }
</style>
</head>
<body>

    <div class="header">
        <img class="seal" src="{{ asset('images/letterhead/solano-seal.png') }}" alt="Bayan ng Solano seal">
        <div class="center">
            <p>Republic of the Philippines</p>
            <p>Province of Nueva Vizcaya</p>
            <h1>MUNICIPALITY OF SOLANO</h1>
            <p>National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</p>
        </div>
        <div class="right-logos">
            <img src="{{ asset('images/letterhead/bagong-pilipinas.png') }}" alt="Bagong Pilipinas">
            <img src="{{ asset('images/letterhead/iso9001-tuvnord.png') }}" alt="ISO 9001">
        </div>
    </div>

    <div class="office-title">MUNICIPAL TREASURER&rsquo;S OFFICE</div>
    <div class="doc-meta">
        Document Code: <b>MTO.F.004</b><br>
        Control Number: <b>{{ $contract->control_number }}</b>
    </div>

    <div class="form-title">APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT</div>

    <p>{{ $contract->date_prepared->format('F j, Y') }}</p>

    <p class="black" style="font-weight:bold; margin-bottom:0;">
        {{ strtoupper($contract->mayor_name) }}
    </p>
    <p style="margin-top:0;">Municipal Mayor<br>Solano, Nueva Vizcaya</p>

    <p>Sir:</p>

    <p>
        In accordance with Ordinance No. 190 series of 1997, I am applying to rent a
        [<span class="checkbox">{{ $contract->lot_count == 1 ? 'X' : '#' }}</span>] one
        [<span class="checkbox">{{ $contract->lot_count == 2 ? 'X' : '#' }}</span>] two
        [<span class="checkbox">{{ $contract->lot_count == 3 ? 'X' : '#' }}</span>] three
        [<span class="checkbox">{{ $contract->lot_count == 4 ? 'X' : '#' }}</span>] four
        [<span class="checkbox">{{ $contract->lot_count >= 5 ? 'X' : '' }}</span>] five
        lots in the Solano Municipal Cemetery at Barangay Roxas, Solano, Nueva Vizcaya,
        subject to the following conditions and agreements:
    </p>

    <table class="plain">
        <tr>
            <td style="width:60%;">1. The dimension of one lot/space is 1 x 2 m or 2 sq m.</td>
            <td>Location: <span class="fill">{{ $contract->plot_location }}</span></td>
        </tr>
    </table>

    <p>
        2. The rental of <span class="money">{{ \App\Support\Money::format($contract->rental_price) }}</span> per lot is for the
        duration of TEN (10) YEARS and renewable every ten (10) years.
    </p>

    <table class="plain">
        <tr>
            <td style="width:38%;">
                3. The rental shall commence on
                <span class="fill">{{ $contract->rental_commence_date->format('Y') }}</span>
                and due on
                <span class="fill">{{ $contract->rental_due_date->format('Y') }}</span>
            </td>
            <td style="width:20%;">Name of Deceased:</td>
            <td>New: <span class="fill">{{ $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? '' }}</span></td>
        </tr>
        <tr>
            <td></td>
            <td></td>
            <td>Old: <span class="fill">{{ $contract->deceased_name_old ?? '' }}</span></td>
        </tr>
        <tr>
            <td></td>
            <td>Died on:</td>
            <td>New: <span class="fill">{{ optional($contract->date_died_new)->format('F j, Y') }}</span></td>
        </tr>
        <tr>
            <td></td>
            <td></td>
            <td>Old: <span class="fill">{{ optional($contract->date_died_old)->format('F j, Y') }}</span></td>
        </tr>
        <tr>
            <td></td>
            <td>Remarks:</td>
            <td>
                [<span class="checkbox">{{ $contract->is_new ? 'X' : '#' }}</span>] New
                &nbsp;&nbsp;&nbsp;
                [<span class="checkbox">{{ $contract->is_renewal ? 'X' : '#' }}</span>] Renewal
            </td>
        </tr>
    </table>

    <p>4. If the rental is not renewed, the lot will be considered abandoned and will be awarded to new applicant.</p>
    <p>5. The burial lot remains the property of the Municipal Government of Solano.</p>
    <p>6. No construction / improvement can be made without clearance / permit from the Municipal Government of Solano.</p>
    <p>7. Any and all constructions shall be approved by the Engineering Office to conform to the approved design and specifications of the Municipal Cemetery.</p>
    <p>The terms and conditions as stated above is understood and accepted.</p>

    <div class="signers">
        <p class="name">{{ strtoupper($contract->lessee_name) }}</p>
        <p class="title">Lessee</p>
        <p>Address: {{ $contract->lessee_address_line }} &nbsp;&nbsp; {{ $contract->lessee_municipality }} &nbsp;&nbsp; {{ $contract->lessee_province }}</p>
    </div>

    <p style="margin-top:18px;">Prepared by:</p>
    <p class="name" style="margin-bottom:0;">{{ strtoupper($contract->preparer_name) }}</p>
    <p class="title">{{ $contract->preparer_position }}</p>

    <table class="plain">
        <tr><td style="width:22%;">Collected by:</td><td><span class="fill">{{ $contract->collector_name }}</span>, {{ $contract->collector_position }}</td></tr>
        <tr><td>Amount Paid:</td><td><span class="fill money">{{ \App\Support\Money::format($contract->amount_paid) }}</span></td></tr>
        <tr><td>OR No.:</td><td><span class="fill">{{ $contract->or_number }}</span></td></tr>
        <tr><td>Date Paid:</td><td><span class="fill">{{ optional($contract->date_paid)->format('F j, Y') }}</span></td></tr>
    </table>

    <div class="approval">
        <div class="block">
            <p>Recommending Approval:</p>
            <p class="name" style="margin-top:36px; margin-bottom:0;">{{ strtoupper($contract->treasurer_name) }}</p>
            <p class="title">Acting Municipal Treasurer</p>
        </div>
        <div class="block">
            <p>Approved by:</p>
            <p class="name" style="margin-top:36px; margin-bottom:0;">{{ strtoupper($contract->mayor_name) }}</p>
            <p class="title">Municipal Mayor</p>
        </div>
    </div>

    <footer class="pagefoot">
        <img src="{{ asset('images/letterhead/onesolano-footer-banner.png') }}" alt="oneSolano">
        <div>
            <b>Mobile Number:</b> 0953-372-1326 / 0955-920-8671 &nbsp;&nbsp;
            <b>Email Address:</b> mto.solano@yahoo.com &nbsp;&nbsp;
            <b>Website:</b> solano.gov.ph<br>
            <b>LGU Facebook Page:</b> facebook.com/OfficialLguSolanoFanpage &nbsp;&nbsp;
            <b>Office Facebook Page:</b> facebook.com/LguSolanoOfficialPage
        </div>
    </footer>

</body>
</html>
