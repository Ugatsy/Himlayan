<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Initial User Seed Password
    |--------------------------------------------------------------------------
    |
    | Password used by UserSeeder for the initial admin accounts on a fresh,
    | empty database. Production (APP_ENV=production) refuses to seed users
    | without it — there is no default password. Local/test environments fall
    | back to a well-known development password so the demo login works.
    |
    */

    'user_password' => env('SEED_USER_PASSWORD'),

];
