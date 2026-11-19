<?php

namespace App\Services;

use App\Models\Contract;
use App\Support\Money;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Facades\View;

/**
 * Single source of truth for the official MTO.F.004 contract document.
 *
 * The Contract Workspace's Print Preview / Download PDF endpoints and the
 * client contract-document emails all render through this service, so the
 * PDF a client is emailed is the same official document staff print or
 * download from the workspace — never a second, divergent rendering path.
 *
 * The document is built entirely in memory (DomPDF string in, PDF bytes
 * out); nothing is written to disk, so there are no temporary files to
 * clean up and no unauthenticated URL that could expose it.
 */
class ContractDocumentService
{
    /**
     * Render the official contract document as HTML (Blade).
     *
     * Derives the Old/New deceased presentation from deceased_records for
     * renewal cycles, then renders contracts.print.individual.
     */
    public function renderHtml(Contract $contract): string
    {
        $contract->loadMissing(['client', 'plot', 'preparedBy']);

        $lotCount = min(5, max(1, (int) ($contract->lot_count ?? 1)));
        $isFamily = $contract->lot_type === 'family';

        // Prepared by: prefer the User relationship, fall back to free-text name on contract
        $preparedByName = $contract->preparedBy?->full_name
            ?? $contract->prepared_by_name
            ?? '';
        $preparedByPosition = $contract->preparedBy?->title ?? $contract->prepared_by_title ?? 'Cemetery Admin';

        // Parse client address into Barangay / Municipality / Province
        $addressParts = array_map('trim', explode(',', $contract->client?->address ?? ''));
        $barangay = $addressParts[0] ?? '';
        $municipality = $addressParts[1] ?? '';
        $province = $addressParts[2] ?? '';

        // Location: prefer contract field, fall back to plot location
        $location = $contract->location ?? $contract->plot?->location ?? '';

        // Per-lot rate for family lots
        $perLotRate = '';
        if ($isFamily && $lotCount > 0 && $contract->total_amount) {
            $perLotRate = Money::format((float) $contract->total_amount / $lotCount);
        }

        // Derive old/new deceased from actual deceased_records table.
        // "New" = latest record; "Old" = second-to-latest (the one before the newest).
        $existingDeceasedNames = [];
        $latestExistingDeathDate = null;
        $deceasedNewName = null;
        $deceasedNewDod = null;
        $deceasedOldName = null;
        $deceasedOldDod = null;

        if ($contract->plot_id) {
            // Sibling contracts on the same plot (for historical deceased context)
            $siblingContracts = Contract::where('plot_id', $contract->plot_id)
                ->where('id', '!=', $contract->id)
                ->with('deceasedRecord')
                ->get();

            foreach ($siblingContracts as $sibling) {
                $name = $sibling->deceasedRecord?->full_name ?? $sibling->deceased_name_new;
                if ($name) {
                    $existingDeceasedNames[] = $name;
                }
                $dod = $sibling->deceasedRecord?->date_of_death ?? $sibling->died_on_new;
                if ($dod) {
                    $dodDate = \Carbon\Carbon::parse($dod);
                    if (! $latestExistingDeathDate || $dodDate->gt($latestExistingDeathDate)) {
                        $latestExistingDeathDate = $dodDate;
                    }
                }
            }

            // Include current contract's old deceased data from denormalized fields
            if ($contract->deceased_name_old) {
                $oldNames = array_map('trim', explode(',', $contract->deceased_name_old));
                $existingDeceasedNames = array_merge($existingDeceasedNames, $oldNames);
            }
            if ($contract->died_on_old) {
                $oldDied = \Carbon\Carbon::parse($contract->died_on_old);
                if (! $latestExistingDeathDate || $oldDied->gt($latestExistingDeathDate)) {
                    $latestExistingDeathDate = $oldDied;
                }
            }
        }

        // Derive old/new from deceased_records (chronological by sort_order)
        // A renewal cycle is its own contract: the deceased interred under
        // earlier cycles live on those contracts, so read the whole chain.
        $records = $contract->isRenewalCycle()
            ? \App\Models\DeceasedRecord::whereIn('contract_id', app(ContractRenewalService::class)->chain($contract)
                ->filter(fn (Contract $c) => $c->created_at <= $contract->created_at)->pluck('id'))
                ->orderBy('created_at')->orderBy('sort_order')->get()
            : $contract->deceasedRecords()->orderBy('sort_order')->get();
        $hasNewDeceased = $contract->isRenewalCycle()
            ? $contract->renewal_kind === ContractRenewalService::KIND_NEW_DECEASED && $records->count() >= 2
            : $contract->contract_type === 'renewal' && $records->count() >= 2;

        if ($hasNewDeceased) {
            // Renew + New Deceased: old = second-to-last, new = last
            $deceasedOldRecord = $records->slice(-2, 1)->first();
            $deceasedNewRecord = $records->last();
            $deceasedOldName = $deceasedOldRecord?->full_name;
            $deceasedOldDod = $deceasedOldRecord?->date_of_death;
            $deceasedNewName = $deceasedNewRecord?->full_name;
            $deceasedNewDod = $deceasedNewRecord?->date_of_death;
        } elseif ($records->count() === 1) {
            // Single deceased record (renew-only or first contract)
            // For renewal-only: show as "Old" (existing), "New" blank
            if ($contract->contract_type === 'renewal') {
                $deceasedOldName = $records->first()?->full_name;
                $deceasedOldDod = $records->first()?->date_of_death;
                $deceasedNewName = null;
                $deceasedNewDod = null;
            } else {
                // New contract: show as "New", "Old" blank
                $deceasedNewName = $records->first()?->full_name;
                $deceasedNewDod = $records->first()?->date_of_death;
                $deceasedOldName = null;
                $deceasedOldDod = null;
            }
        }

        return View::make('contracts.print.individual', [
            'contract' => $contract,
            'lotCount' => $lotCount,
            'isFamily' => $isFamily,
            'location' => $location,
            'preparedByName' => $preparedByName,
            'preparedByPosition' => $preparedByPosition,
            'barangay' => $barangay,
            'municipality' => $municipality,
            'province' => $province,
            'perLotRate' => $perLotRate,
            'collectedByPosition' => '',
            'existingDeceasedNames' => $existingDeceasedNames,
            'latestExistingDeathDate' => $latestExistingDeathDate,
            'deceasedNewName' => $deceasedNewName,
            'deceasedNewDod' => $deceasedNewDod,
            'deceasedOldName' => $deceasedOldName,
            'deceasedOldDod' => $deceasedOldDod,
        ])->render();
    }

    /**
     * Build the official contract PDF — the same 8.5in x 13in form the
     * Download PDF endpoint serves.
     */
    public function makePdf(Contract $contract): \Barryvdh\DomPDF\PDF
    {
        // DomPDF's PNG alpha-compositing of the letterhead seals is memory
        // hungry; raise the ceiling for the rest of this request so the
        // render can never exhaust memory and fatally kill a contract
        // generate/release/renew call (a fatal OOM is not catchable).
        ini_set('memory_limit', '512M');

        return Pdf::loadHTML($this->renderHtml($contract))
            ->setPaper([0, 0, 8.5 * 72, 13 * 72], 'portrait')
            ->setOptions([
                'isRemoteEnabled' => false,
                'isHtml5ParserEnabled' => true,
                'isFontSubsettingEnabled' => true,
                'defaultFont' => 'Cambria',
                'isPhpEnabled' => false,
                'isJavascriptEnabled' => false,
            ]);
    }

    /**
     * Raw PDF bytes for email attachment (in-memory; never written to disk).
     */
    public function pdfBinary(Contract $contract): string
    {
        return $this->makePdf($contract)->output();
    }

    /**
     * Filename used by the Download PDF endpoint.
     */
    public function downloadName(Contract $contract): string
    {
        return 'MTO.F.004-'.$contract->contract_number.'.pdf';
    }

    /**
     * Filename used for the PDF attached to client emails.
     */
    public function attachmentName(Contract $contract): string
    {
        return 'Himlayan-Contract-'.($contract->contract_number ?: $contract->getKey()).'.pdf';
    }
}
