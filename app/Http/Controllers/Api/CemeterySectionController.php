<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CemeterySection;
use Illuminate\Http\JsonResponse;

class CemeterySectionController extends Controller
{
    public function index(): JsonResponse
    {
        $sections = CemeterySection::orderBy('sort_order')->get();

        return response()->json(['success' => true, 'data' => $sections]);
    }
}
