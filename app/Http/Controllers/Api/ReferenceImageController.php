<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\ReferenceImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class ReferenceImageController extends Controller
{
    private static function toBool(mixed $value): bool
    {
        return filter_var($value, FILTER_VALIDATE_BOOLEAN);
    }

    public function index(Request $request): JsonResponse
    {
        $query = ReferenceImage::query();

        if ($request->boolean('public_map') || ! in_array($request->user()?->role, ['engineer', 'super_admin', 'cemetery_admin'], true)) {
            $query->where('public_visible', true);
        }

        if ($cemeteryId = $request->query('cemetery_id')) {
            $query->where('cemetery_id', $cemeteryId);
        }

        $images = $query->orderBy('z_index')->orderBy('created_at')->get();

        return response()->json(['success' => true, 'data' => $images]);
    }

    public function store(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'image' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:20480'],
                'name' => ['nullable', 'string', 'max:255'],
                'cemetery_id' => ['nullable', 'string'],
                'center_lat' => ['required', 'numeric'],
                'center_lng' => ['required', 'numeric'],
                'width_m' => ['required', 'numeric', 'min:0.01'],
                'height_m' => ['required', 'numeric', 'min:0.01'],
                'rotation' => ['nullable', 'numeric'],
                'opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'locked' => ['nullable', 'string'],
                'visible' => ['nullable', 'string'],
                'public_visible' => ['nullable', 'in:true,false,1,0'],
                'z_index' => ['nullable', 'integer', 'min:0'],
                'flip_horizontal' => ['nullable', 'string'],
                'flip_vertical' => ['nullable', 'string'],
            ]);

            $file = $request->file('image');
            // Derive the extension from the sniffed MIME type, not the
            // client-supplied filename. `mimes:` validates content, so genuine
            // PNG bytes named `plan.svg` pass — and were then written to disk
            // as `.svg`, which nothing would render. (Laravel's own
            // shouldBlockPhpUpload already rejects php/phtml/phar names
            // outright, so an executable extension never reaches this line.)
            $extension = $file->extension() ?: 'png';
            $filename = ReferenceImage::generateId().'.'.$extension;
            $path = $file->storeAs('reference-images', $filename, 'public');

            $image = ReferenceImage::create([
                'id' => ReferenceImage::generateId(),
                'cemetery_id' => $data['cemetery_id'] ?? null,
                'name' => $data['name'] ?? $file->getClientOriginalName(),
                'image_path' => $path,
                'center_lat' => $data['center_lat'],
                'center_lng' => $data['center_lng'],
                'width_m' => $data['width_m'],
                'height_m' => $data['height_m'],
                'rotation' => $data['rotation'] ?? 0,
                'opacity' => $data['opacity'] ?? 50,
                'locked' => self::toBool($data['locked'] ?? false),
                'visible' => self::toBool($data['visible'] ?? true),
                'public_visible' => self::toBool($data['public_visible'] ?? true),
                'z_index' => $data['z_index'] ?? 0,
                'flip_horizontal' => self::toBool($data['flip_horizontal'] ?? false),
                'flip_vertical' => self::toBool($data['flip_vertical'] ?? false),
            ]);

            ActivityLog::record('CREATE_REFERENCE_IMAGE', 'Map', 'Uploaded reference image "'.$image->name.'".', $request);

            return response()->json(['success' => true, 'data' => $image], 201);
        } catch (ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to upload reference image: '.$e->getMessage(),
            ], 500);
        }
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $image = ReferenceImage::find($id);

        if (! $image) {
            return response()->json(['success' => false, 'error' => 'Reference image not found'], 404);
        }

        try {
            $data = $request->validate([
                'name' => ['sometimes', 'string', 'max:255'],
                'center_lat' => ['sometimes', 'numeric'],
                'center_lng' => ['sometimes', 'numeric'],
                'width_m' => ['sometimes', 'numeric', 'min:0.01'],
                'height_m' => ['sometimes', 'numeric', 'min:0.01'],
                'rotation' => ['sometimes', 'numeric'],
                'opacity' => ['sometimes', 'numeric', 'min:0', 'max:100'],
                'locked' => ['sometimes', 'boolean'],
                'visible' => ['sometimes', 'boolean'],
                'public_visible' => ['sometimes', 'boolean'],
                'z_index' => ['sometimes', 'integer', 'min:0'],
                'flip_horizontal' => ['sometimes', 'boolean'],
                'flip_vertical' => ['sometimes', 'boolean'],
            ]);

            $image->fill($data);
            $image->save();

            ActivityLog::record('UPDATE_REFERENCE_IMAGE', 'Map', 'Updated reference image "'.$image->name.'".', $request);

            return response()->json(['success' => true, 'data' => $image->refresh()]);
        } catch (ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to update reference image: '.$e->getMessage(),
            ], 500);
        }
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $image = ReferenceImage::find($id);

        if (! $image) {
            return response()->json(['success' => false, 'error' => 'Reference image not found'], 404);
        }

        ActivityLog::record('DELETE_REFERENCE_IMAGE', 'Map', 'Deleted reference image "'.$image->name.'".', $request, 'high');

        Storage::disk('public')->delete($image->image_path);
        $image->delete();

        return response()->json(['success' => true, 'data' => $image]);
    }
}
