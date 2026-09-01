<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('reference_images', function (Blueprint $table) {
            $table->decimal('original_width', 10, 2)->nullable()->after('image_path');
            $table->decimal('original_height', 10, 2)->nullable()->after('original_width');
            $table->decimal('scale', 10, 4)->default(1)->after('original_height');
        });

        $images = DB::table('reference_images')->get();
        foreach ($images as $img) {
            DB::table('reference_images')->where('id', $img->id)->update([
                'original_width' => $img->width_m ?? 37.5,
                'original_height' => $img->height_m ?? 45,
                'scale' => 1,
            ]);
        }

        Schema::table('reference_images', function (Blueprint $table) {
            $table->dropColumn(['width_m', 'height_m']);
        });
    }

    public function down(): void
    {
        Schema::table('reference_images', function (Blueprint $table) {
            $table->decimal('width_m', 10, 4)->nullable()->after('image_path');
            $table->decimal('height_m', 10, 4)->nullable()->after('width_m');
        });

        $images = DB::table('reference_images')->get();
        foreach ($images as $img) {
            DB::table('reference_images')->where('id', $img->id)->update([
                'width_m' => ($img->original_width ?? 37.5) * ($img->scale ?? 1),
                'height_m' => ($img->original_height ?? 45) * ($img->scale ?? 1),
            ]);
        }

        Schema::table('reference_images', function (Blueprint $table) {
            $table->dropColumn(['original_width', 'original_height', 'scale']);
        });
    }
};
