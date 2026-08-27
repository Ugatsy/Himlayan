<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Municipal Officials
    |--------------------------------------------------------------------------
    |
    | Default signatories for official documents (MTO.F.004 contract, etc.).
    | Update these when office holders change — one-line edit, no template edit.
    |
    */

    'mayor' => env('MUNICIPAL_MAYOR', 'ATTY. PHILIP A. DACAYO'),
    'mayor_title' => env('MUNICIPAL_MAYOR_TITLE', 'Municipal Mayor'),

    'treasurer' => env('MUNICIPAL_TREASURER', 'ROGELIO A. BALANGATAN'),
    'treasurer_title' => env('MUNICIPAL_TREASURER_TITLE', 'Acting Municipal Treasurer'),
];
