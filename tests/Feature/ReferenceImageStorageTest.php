<?php

namespace Tests\Feature;

use App\Models\CemeteryMap;
use App\Models\ReferenceImage;
use App\Models\User;
use App\Http\Controllers\StorageFileController;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Reference images have to survive the round trip: upload -> row + bytes on the
 * `public` disk -> the row's `image_path` resolves over HTTP at
 * `/storage/{image_path}`, which is exactly how all five frontends build the
 * thumbnail and overlay URLs.
 *
 * The `/storage` half is the regression guard. `config/filesystems.php` used to
 * set `serve => true` on the `local` disk (root `app/private`), which made
 * Laravel claim the `/storage` prefix and serve from the wrong directory — so
 * every reference image and avatar 404'd even though both were stored
 * correctly. Avatars share the same disk, so they are covered here too.
 */
class ReferenceImageStorageTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'cemetery-refimg-test';

    private function superAdmin(): User
    {
        return User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'email_verified_at' => now(),
        ]);
    }

    private function seedCemetery(): CemeteryMap
    {
        return CemeteryMap::create([
            'id' => 'map-refimg-test',
            'cemetery_id' => self::CEMETERY,
            'name' => 'Curifang',
            'boundary_data' => ['type' => 'FeatureCollection', 'features' => []],
        ]);
    }

    private function png(): UploadedFile
    {
        return UploadedFile::fake()->image('plan.png', 40, 30);
    }

    /**
     * Genuine PNG bytes, so `mimes:` sniffing sees an image and the upload
     * gets past validation. UploadedFile::fake()->image() cannot be reused for
     * this: it derives the encoded format from the *filename* extension, so a
     * spoofed name would not produce PNG bytes to begin with.
     */
    private function realPngBytes(): string
    {
        ob_start();
        imagepng(imagecreatetruecolor(4, 4));

        return (string) ob_get_clean();
    }

    /**
     * A real UploadedFile whose bytes are PNG but whose name says otherwise.
     *
     * UploadedFile::fake() cannot express this: Illuminate\Http\Testing\File
     * derives getMimeType() from the *name*, so a mismatched name would not
     * carry PNG bytes as far as validation. This uses the genuine Symfony
     * UploadedFile (test mode) so the controller sees content-based sniffing,
     * exactly as it does in production.
     */
    private function uploadedFileNamed(string $name, string $bytes): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'refimg-spoof');
        $this->assertIsString($path);
        file_put_contents($path, $bytes);

        return new UploadedFile($path, $name, null, null, true);
    }

    /**
     * The front end always posts multipart FormData, so every scalar arrives as
     * a string — which is why the boolean rules are `nullable|string` and are
     * coerced by the controller's toBool().
     *
     * @return array<string, mixed>
     */
    private function uploadPayload(UploadedFile $file, array $overrides = []): array
    {
        return array_merge([
            'image' => $file,
            'name' => 'Old survey plan',
            'cemetery_id' => self::CEMETERY,
            'center_lat' => '16.5177876',
            'center_lng' => '121.2087728',
            'width_m' => '120.5',
            'height_m' => '90.25',
            'opacity' => '50',
            'rotation' => '0',
            'visible' => 'true',
            'locked' => 'false',
        ], $overrides);
    }

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
    }

    // --- the /storage serving contract -------------------------------------

    public function test_uploaded_reference_image_is_served_over_http(): void
    {
        $user = $this->superAdmin();
        $this->seedCemetery();

        $response = $this->actingAs($user)->post('/api/reference-images', $this->uploadPayload($this->png()));
        $response->assertCreated();

        $imagePath = $response->json('data.image_path');

        // Note the filename UUID and the row id are generated independently
        // (two separate generateId() calls in store()), so they never match —
        // only the shape is contractual here.
        $this->assertMatchesRegularExpression(
            '#^reference-images/refimg-[0-9a-f-]{36}\.png$#',
            $imagePath
        );
        Storage::disk('public')->assertExists($imagePath);

        // This is the URL ReferenceImagesPanel and RotatedImageOverlay build:
        // `/storage/${image_path}`.
        $this->get('/storage/'.$imagePath)
            ->assertOk()
            ->assertHeader('Content-Type', 'image/png');
    }

    public function test_avatar_on_the_same_disk_is_served_over_http(): void
    {
        // Guard against the `/storage` prefix regressing to a single purpose:
        // avatars live on the same `public` disk under `avatars/`.
        Storage::disk('public')->put('avatars/mine.png', 'binary');

        $this->get('/storage/avatars/mine.png')
            ->assertOk()
            ->assertHeader('Content-Type', 'image/png');
    }

    public function test_storage_route_is_cacheable_and_not_the_local_disk(): void
    {
        // `serve => true` on the `local` disk makes the framework register its
        // own `/storage/{path}` (storage.local) pointing at `app/private`. That
        // route is first-match-wins, so it shadows anything added later.
        $routes = collect(app('router')->getRoutes()->getRoutes())
            ->filter(fn ($route) => $route->uri() === 'storage/{path}')
            ->values();

        $this->assertCount(1, $routes, 'exactly one route may claim /storage/{path}');
        $this->assertSame(
            'storage.file',
            $routes->first()->getName(),
            'the local disk must not claim /storage — it points at app/private'
        );

        // deploy.yml runs `route:cache`, which refuses to serialise closures.
        // A controller reference is what keeps this route alive through a
        // deploy; an inline closure would blow up `route:cache` instead.
        $this->assertIsString($routes->first()->getAction('uses'));
        $this->assertSame(
            StorageFileController::class.'@__invoke',
            $routes->first()->getAction('uses')
        );
    }

    public function test_missing_file_is_a_404_not_a_500(): void
    {
        $this->get('/storage/reference-images/refimg-does-not-exist.png')->assertNotFound();
    }

    public function test_files_outside_the_public_disk_are_not_reachable(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('app/private.png', 'secret');

        $this->get('/storage/app/private.png')->assertNotFound();
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function traversalProvider(): array
    {
        return [
            'parent segment' => ['reference-images/../../.env'],
            'encoded-ish parent' => ['reference-images/..%2F..%2F.env'],
            'leading slash' => ['/etc/passwd.png'],
            'nested escape' => ['reference-images/../../../composer.json'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('traversalProvider')]
    public function test_path_traversal_attempts_are_refused(string $path): void
    {
        $this->get('/storage/'.$path)->assertNotFound();
    }

    public function test_non_image_extensions_are_refused(): void
    {
        Storage::disk('public')->put('reference-images/evil.php', '<?php echo 1;');
        Storage::disk('public')->put('reference-images/notes.txt', 'hello');

        $this->get('/storage/reference-images/evil.php')->assertNotFound();
        $this->get('/storage/reference-images/notes.txt')->assertNotFound();
    }

    // --- the store() contract -----------------------------------------------

    public function test_store_persists_z_index(): void
    {
        // store() read `$data['z_index']` while never validating it, and
        // validate() only returns validated keys — so every upload landed on 0
        // and the panel's stacking order was whatever created_at happened to say.
        $user = $this->superAdmin();
        $this->seedCemetery();

        $response = $this->actingAs($user)->post(
            '/api/reference-images',
            $this->uploadPayload($this->png(), ['z_index' => 7])
        );

        $response->assertCreated()->assertJsonPath('data.z_index', 7);

        $this->assertSame(7, ReferenceImage::find($response->json('data.id'))->z_index);
    }

    public function test_store_derives_the_extension_from_content_not_the_filename(): void
    {
        // `mimes:` sniffs content, so genuine PNG bytes named `plan.svg` pass
        // validation — but store() used to name the file from
        // getClientOriginalExtension(), writing it to disk as `.svg`. That also
        // breaks display: the /storage route only serves the five raster
        // extensions the app actually writes, so the thumbnail 404s.
        // (Laravel's own shouldBlockPhpUpload already rejects php/phtml/phar
        // names outright, so a spoofed executable extension never reaches us.)
        $user = $this->superAdmin();
        $this->seedCemetery();

        $misnamed = $this->uploadedFileNamed('plan.svg', $this->realPngBytes());

        $response = $this->actingAs($user)->post('/api/reference-images', $this->uploadPayload($misnamed));

        $response->assertCreated();
        $this->assertStringEndsWith('.png', $response->json('data.image_path'));
        Storage::disk('public')->assertExists($response->json('data.image_path'));
    }

    public function test_store_still_requires_the_binary(): void
    {
        // Undo/redo used to replay a row as a JSON body with no file, which
        // this rule rejects. The front end now re-sends the cached File, but
        // the server contract has to stay honest.
        $user = $this->superAdmin();
        $this->seedCemetery();

        $payload = $this->uploadPayload($this->png());
        unset($payload['image']);

        $this->actingAs($user)
            ->post('/api/reference-images', $payload)
            ->assertStatus(422)
            ->assertJsonValidationErrors('image');
    }

    public function test_destroy_removes_both_the_row_and_the_bytes(): void
    {
        $user = $this->superAdmin();
        $this->seedCemetery();

        $response = $this->actingAs($user)->post('/api/reference-images', $this->uploadPayload($this->png()));
        $response->assertCreated();

        $id = $response->json('data.id');
        $imagePath = $response->json('data.image_path');

        $this->actingAs($user)->delete("/api/reference-images/{$id}")->assertOk();

        $this->assertNull(ReferenceImage::find($id));
        Storage::disk('public')->assertMissing($imagePath);
    }

    public function test_upload_requires_an_authorised_map_editor(): void
    {
        $this->seedCemetery();

        $this->post('/api/reference-images', $this->uploadPayload($this->png()))
            ->assertUnauthorized();

        $this->assertSame([], Storage::disk('public')->allFiles());
        $this->assertSame(0, ReferenceImage::count());
    }

    public function test_index_lists_stored_images_for_the_cemetery(): void
    {
        $user = $this->superAdmin();
        $this->seedCemetery();

        $this->actingAs($user)->post('/api/reference-images', $this->uploadPayload($this->png()))->assertCreated();

        $this->get('/api/reference-images?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'data');
    }

    public function test_engineer_can_toggle_public_visibility_without_hiding_the_workspace_image(): void
    {
        $this->seedCemetery();
        $engineer = User::factory()->create(['role' => 'engineer', 'email_verified_at' => now()]);
        $id = $this->actingAs($engineer)->post('/api/reference-images', $this->uploadPayload($this->png()))
            ->assertCreated()->json('data.id');

        $this->putJson('/api/reference-images/'.$id, ['public_visible' => false])
            ->assertOk()->assertJsonPath('data.public_visible', false)->assertJsonPath('data.visible', true);
        $this->getJson('/api/reference-images')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/reference-images?public_map=true')->assertOk()->assertJsonCount(0, 'data');

        $this->putJson('/api/reference-images/'.$id, ['public_visible' => 'invalid'])->assertUnprocessable();
        $this->putJson('/api/reference-images/'.$id, ['public_visible' => true])->assertOk();
        $this->getJson('/api/reference-images?public_map=true')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_guests_cannot_list_hidden_images_or_change_public_visibility(): void
    {
        $image = ReferenceImage::create([
            'id' => 'private-plan', 'image_path' => 'reference-images/private.png', 'public_visible' => false,
        ]);
        ReferenceImage::create(['id' => 'public-plan', 'image_path' => 'reference-images/public.png']);

        $this->getJson('/api/reference-images?public_map=false')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', 'public-plan');
        $this->putJson('/api/reference-images/'.$image->id, ['public_visible' => true])->assertUnauthorized();
    }

    public function test_upload_can_restore_an_image_hidden_from_the_public_map(): void
    {
        $this->seedCemetery();
        $this->actingAs($this->superAdmin())->post('/api/reference-images', $this->uploadPayload($this->png(), [
            'public_visible' => 'false',
        ]))->assertCreated()->assertJsonPath('data.public_visible', false);
    }
}
