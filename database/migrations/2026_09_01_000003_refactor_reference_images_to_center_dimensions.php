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
            $table->decimal('center_lat', 10, 7)->nullable()->after('image_path');
            $table->decimal('center_lng', 10, 7)->nullable()->after('center_lat');
            $table->decimal('width_m', 10, 4)->nullable()->after('center_lng');
            $table->decimal('height_m', 10, 4)->nullable()->after('width_m');
        });

        $images = DB::table('reference_images')->get();
        foreach ($images as $img) {
            $centerLat = ($img->bounds_north + $img->bounds_south) / 2;
            $centerLng = ($img->bounds_east + $img->bounds_west) / 2;
            $latRange = abs($img->bounds_north - $img->bounds_south);
            $lngRange = abs($img->bounds_east - $img->bounds_west);

            $metersPerDegLat = 111320;
            $metersPerDegLng = 111320 * cos(deg2rad($centerLat));
            $widthM = $lngRange * $metersPerDegLng;
            $heightM = $latRange * $metersPerDegLat;

            DB::table('reference_images')->where('id', $img->id)->update([
                'center_lat' => $centerLat,
                'center_lng' => $centerLng,
                'width_m' => max($widthM, 0.1),
                'height_m' => max($heightM, 0.1),
            ]);
        }

        Schema::table('reference_images', function (Blueprint $table) {
            $table->dropColumn(['bounds_north', 'bounds_south', 'bounds_east', 'bounds_west']);
        });
    }

    public function down(): void
    {
        Schema::table('reference_images', function (Blueprint $table) {
            $table->decimal('bounds_north', 10, 7)->nullable()->after('image_path');
            $table->decimal('bounds_south', 10, 7)->nullable()->after('bounds_north');
            $table->decimal('bounds_east', 10, 7)->nullable()->after('bounds_south');
            $table->decimal('bounds_west', 10, 7)->nullable()->after('bounds_east');
        });

        $images = DB::table('reference_images')->get();
        foreach ($images as $img) {
            if ($img->center_lat === null || $img->center_lng === null || $img->width_m === null || $img->height_m === null) {
                continue;
            }

            $metersPerDegLat = 111320;
            $metersPerDegLng = 111320 * cos(deg2rad($img->center_lat));
            $halfWidthDeg = ($img->width_m / 2) / max($metersPerDegLng, 0.0001);
            $halfHeightDeg = ($img->height_m / 2) / max($metersPerDegLat, 0.0001);

            DB::table('reference_images')->where('id', $img->id)->update([
                'bounds_north' => $img->center_lat + $halfHeightDeg,
                'bounds_south' => $img->center_lat - $halfHeightDeg,
                'bounds_east' => $img->center_lng + $halfWidthDeg,
                'bounds_west' => $img->center_lng - $halfWidthDeg,
            ]);
        }

        Schema::table('reference_images', function (Blueprint $table) {
            $table->dropColumn(['center_lat', 'center_lng', 'width_m', 'height_m']);
        });
    }
};
