<?php

/**
 * Nueva Vizcaya municipality and barangay reference data.
 *
 * Sourced from PSA PSGC (Philippine Standard Geographic Code) via PhilAtlas.
 * Last updated: 2020 census data (275 barangays across 15 municipalities).
 *
 * To update: edit resources/data/nueva-vizcaya-addresses.json, then run
 *   php artisan config:cache   (production)
 *   php artisan config:clear   (local dev)
 */

return [
    'municipalities' => array_keys(json_decode(
        file_get_contents(resource_path('data/nueva-vizcaya-addresses.json')),
        true
    )),

    'barangays' => json_decode(
        file_get_contents(resource_path('data/nueva-vizcaya-addresses.json')),
        true
    ),
];
