<?php

namespace App\Observers;

use App\Models\Contract;
use App\Models\Plot;

class ContractObserver
{
    public function saved(Contract $contract): void
    {
        $this->restoreSoftDeletedPlotIfActiveLease($contract);
        $this->relinkByPlotNumber($contract);
    }

    private function restoreSoftDeletedPlotIfActiveLease(Contract $contract): void
    {
        if (! $contract->plot_id) {
            return;
        }

        $plot = Plot::withTrashed()->find($contract->plot_id);

        if (! $plot || ! $plot->trashed()) {
            return;
        }

        if ($this->isActiveLease($contract)) {
            $plot->restore();
        }
    }

    private function relinkByPlotNumber(Contract $contract): void
    {
        if ($contract->plot_id || ! $contract->space_number) {
            return;
        }

        if (! $this->isActiveLease($contract)) {
            return;
        }

        $plotNumber = $this->extractPlotNumber($contract->space_number);

        if (! $plotNumber) {
            return;
        }

        $plot = Plot::withTrashed()
            ->where('plot_number', $plotNumber)
            ->first();

        if ($plot && ! $plot->trashed()) {
            $contract->update(['plot_id' => $plot->id]);
        }
    }

    private function isActiveLease(Contract $contract): bool
    {
        if (in_array($contract->status, [
            Contract::STATUS_APPROVED,
            Contract::STATUS_RELEASED,
        ], true)) {
            return true;
        }

        if ($contract->status === Contract::STATUS_CANCELLED) {
            return false;
        }

        if ($contract->commencement_date && $contract->expiration_date) {
            $now = now();
            if ($contract->commencement_date->lte($now) && $contract->expiration_date->gte($now)) {
                return true;
            }
        }

        return false;
    }

    private function extractPlotNumber(string $spaceNumber): ?string
    {
        if (preg_match('/^(.+)-\d{2}$/', $spaceNumber, $matches)) {
            return $matches[1];
        }

        return $spaceNumber;
    }
}
