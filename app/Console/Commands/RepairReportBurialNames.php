<?php

namespace App\Console\Commands;

use App\Models\Burial;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class RepairReportBurialNames extends Command
{
    protected $signature = 'reports:repair-burial-names {--apply : Confirm and apply the listed corrections}';

    protected $description = 'List and optionally repair finalized burial snapshots with duplicated old and new names';

    public function handle(): int
    {
        $rows = DB::table('burials')
            ->join('contracts', 'contracts.id', '=', 'burials.contract_id')
            ->where('burials.burial_status', 'completed')
            ->where('burials.notes', 'like', 'Finalized from contract %')
            ->whereColumn('burials.deceased_name', 'burials.deceased_name_new')
            ->whereRaw("trim(coalesce(contracts.deceased_name_old, '')) <> ''")
            ->whereColumn('contracts.deceased_name_old', '<>', 'burials.deceased_name')
            ->orderBy('burials.id')
            ->get([
                'burials.id', 'burials.contract_id', 'contracts.contract_number', 'burials.notes',
                'burials.deceased_name', 'contracts.deceased_name_old as corrected_name',
            ]);

        if ($rows->isEmpty()) {
            $this->info('No affected burial snapshots found.');

            return self::SUCCESS;
        }

        $this->table(['Burial ID', 'Contract', 'Current old name', 'Corrected old name'], $rows->map(
            fn ($row) => [$row->id, $row->contract_number, $row->deceased_name, $row->corrected_name]
        )->all());

        if (! $this->option('apply') || ! $this->confirm('Apply the corrections listed above?')) {
            $this->info('No burial snapshots changed.');

            return self::SUCCESS;
        }

        $updated = DB::transaction(fn () => $rows->sum(fn ($row) => Burial::query()->whereKey($row->id)
            ->where('contract_id', $row->contract_id)
            ->where('notes', $row->notes)
            ->where('burial_status', 'completed')
            ->where('deceased_name', $row->deceased_name)
            ->where('deceased_name_new', $row->deceased_name)
            ->whereHas('contract', fn ($q) => $q->where('deceased_name_old', $row->corrected_name))
            ->update(['deceased_name' => $row->corrected_name])));

        $this->info("Updated {$updated} of {$rows->count()} listed burial snapshots.");

        return self::SUCCESS;
    }
}
