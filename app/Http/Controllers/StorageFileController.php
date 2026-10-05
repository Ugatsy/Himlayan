<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * Serves files from the `public` disk over `/storage/{path}`.
 *
 * On a stock Laravel install `php artisan storage:link` symlinks
 * `public/storage` to `storage/app/public`, and the web server answers these
 * URLs straight off disk without booting PHP. That does not hold on the
 * Hostinger layout: the document root is `domains/<domain>/public_html` while
 * the application lives in the sibling `domains/<domain>/laravel-app`
 * directory, and the deploy only mirrors `public/build` across. Nothing maps
 * `/storage` onto `laravel-app/storage/app/public`, so every `/storage/*`
 * request falls through to the front controller — where no route matched it —
 * and 404s. That is why reference images and profile avatars upload fine and
 * then render broken.
 *
 * This route is the fallback for that layout. Where the symlink or the Docker
 * `public/` docroot does resolve, the web server answers first and this
 * controller never runs.
 */
class StorageFileController extends Controller
{
    /**
     * Extensions this application actually writes to the `public` disk:
     * `reference-images/*` (png, jpg, jpeg, webp per the `mimes` rule in
     * ReferenceImageController::store) and `avatars/*` (jpeg, png, jpg, webp,
     * gif per ProfileUpdateRequest). Nothing else is allowed through, so a
     * stray `.php` or `.htaccess` on the disk can never be read or executed.
     */
    private const ALLOWED_MIME_TYPES = [
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'gif' => 'image/gif',
    ];

    public function __invoke(Request $request, string $path): Response
    {
        $relative = $this->resolveSafePath($path);

        if ($relative === null) {
            abort(404);
        }

        $disk = Storage::disk('public');

        if (! $disk->exists($relative)) {
            abort(404);
        }

        $root = realpath($disk->path(''));
        $absolute = realpath($disk->path($relative));

        // Belt and braces: the segment filter above already rejects `.` and
        // `..`, but a symlink planted inside the disk root would still escape.
        if ($root === false || $absolute === false || ! str_starts_with($absolute, $root.DIRECTORY_SEPARATOR)) {
            abort(404);
        }

        $extension = strtolower(pathinfo($relative, PATHINFO_EXTENSION));

        // Upload names are unique (`refimg-<uuid>.<ext>`, `avatars/<random>.<ext>`)
        // and a given name is never rewritten, so the bytes behind a URL are
        // immutable and can be cached hard.
        return response()->file($absolute, [
            'Content-Type' => self::ALLOWED_MIME_TYPES[$extension],
            'Cache-Control' => 'public, max-age=31536000, immutable',
        ]);
    }

    /**
     * Normalise a wildcard route segment into a disk-relative path, or null if
     * it is not something we are willing to serve.
     */
    private function resolveSafePath(string $path): ?string
    {
        if ($path === '' || str_contains($path, "\0")) {
            return null;
        }

        $segments = explode('/', str_replace('\\', '/', $path));

        foreach ($segments as $segment) {
            if ($segment === '' || $segment === '.' || $segment === '..') {
                return null;
            }
        }

        $relative = implode('/', $segments);

        if (! array_key_exists(strtolower(pathinfo($relative, PATHINFO_EXTENSION)), self::ALLOWED_MIME_TYPES)) {
            return null;
        }

        return $relative;
    }
}