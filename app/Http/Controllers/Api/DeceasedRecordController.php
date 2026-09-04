<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DeceasedRecord;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DeceasedRecordController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $records = DeceasedRecord::with([
            'contract' => function ($q) {
                $q->with(['client', 'plot']);
            },
            'inquiry',
        ])
            ->orderByDesc('date_of_death')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'success' => true,
            'data' => $records,
        ]);
    }

    public function show(string $id): JsonResponse
    {
        $record = DeceasedRecord::with([
            'contract' => function ($q) {
                $q->with(['client', 'plot']);
            },
            'inquiry',
        ])->findOrFail($id);

        return response()->json([
            'success' => true,
            'data' => $record,
        ]);
    }
}
