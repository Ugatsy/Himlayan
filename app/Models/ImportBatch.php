<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ImportBatch extends Model
{
    use HasFactory;

    protected $keyType = 'string';
    public $incrementing = false;

    protected $fillable = [
        'id',
        'source_file',
        'file_type',
        'user_id',
        'rows_total',
        'rows_imported',
        'rows_skipped',
        'errors',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'rows_total' => 'integer',
            'rows_imported' => 'integer',
            'rows_skipped' => 'integer',
            'errors' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function logs(): HasMany
    {
        return $this->hasMany(ImportBatchLog::class, 'import_batch_id');
    }

    public function clients(): HasMany
    {
        return $this->hasMany(Client::class, 'import_batch_id');
    }

    public function contracts(): HasMany
    {
        return $this->hasMany(Contract::class, 'import_batch_id');
    }

    public function deceasedRecords(): HasMany
    {
        return $this->hasMany(DeceasedRecord::class, 'import_batch_id');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class, 'import_batch_id');
    }
}
