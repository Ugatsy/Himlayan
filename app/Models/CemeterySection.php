<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class CemeterySection extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'code',
        'label',
        'layout_type',
        'sort_order',
    ];

    public function toArray(): array
    {
        $array = parent::toArray();

        $array['name'] = $this->label;

        return $array;
    }
}
