<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Client;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class ClientController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => Client::orderByDesc('created_at')->get(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'full_name' => ['required', 'string'],
            'first_name' => ['nullable', 'string', 'max:100'],
            'last_name' => ['nullable', 'string', 'max:100'],
            'middle_name' => ['nullable', 'string', 'max:100'],
            'contact_number' => ['nullable', 'string'],
            'email' => ['nullable', 'email'],
            'address' => ['nullable', 'string'],
            'address_no' => ['nullable', 'string', 'max:50'],
            'street' => ['nullable', 'string', 'max:255'],
            'barangay' => ['nullable', 'string', 'max:255'],
            'municipality' => ['nullable', 'string', 'max:255'],
            'id_number' => ['nullable', 'string'],
            'id_type' => ['nullable', 'string'],
        ]);

        $client = Client::create([
            'id' => 'cli-'.Str::uuid(),
            'full_name' => $data['full_name'],
            'first_name' => $data['first_name'] ?? null,
            'last_name' => $data['last_name'] ?? null,
            'middle_name' => $data['middle_name'] ?? null,
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
            'address' => $data['address'] ?? null,
            'address_no' => $data['address_no'] ?? null,
            'street' => $data['street'] ?? null,
            'barangay' => $data['barangay'] ?? null,
            'municipality' => $data['municipality'] ?? null,
            'id_number' => $data['id_number'] ?? null,
            'id_type' => $data['id_type'] ?? null,
        ]);

        ActivityLog::record('CREATE_CLIENT', 'Clients', "Added client {$client->full_name}", $request);

        return response()->json(['success' => true, 'data' => $client]);
    }
}
