<?php

use App\Services\FeatureService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Retires the `feature.gallery` flag.
 *
 * The lot-type gallery was cut from the public landing page: it described the
 * three lot types as if a visitor were choosing one, which is not how the
 * process works — the RCC Memorial Clerk assigns the lot. Nothing reads
 * `features.tools.gallery` any more, so leaving the key would have put a
 * Control Panel toggle in front of super admins that silently does nothing.
 *
 * The gallery was never backed by a table: `GALLERY_ITEMS` in
 * `resources/js/Components/Public/landing/content.ts` was a static array of
 * photographs. Only the orphaned settings row is removed here.
 */
return new class extends Migration
{
    private const RETIRED_SETTING_KEYS = [
        'feature.gallery',
    ];

    public function up(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->whereIn('key', self::RETIRED_SETTING_KEYS)->delete();
        }

        // `FeatureService::all()` memoises the resolved flag map for an hour,
        // so without this an existing install keeps serving `tools.gallery` —
        // and a Control Panel toggle that does nothing — until the entry
        // expires on its own. The seeded path is unaffected (no cache yet).
        FeatureService::forget();
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            foreach (self::RETIRED_SETTING_KEYS as $key) {
                DB::table('settings')->updateOrInsert(['key' => $key], ['value' => '1']);
            }
        }
    }
};
