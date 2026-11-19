<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\CemeteryMap;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use PDO;
use PHPUnit\Framework\Attributes\Depends;
use Tests\TestCase;

class TwoPlotAutomaticMatchingAcceptanceTest extends TestCase
{
    private const CEMETERY = 'acceptance-two-plot-cemetery';

    private static ?PDO $database = null;

    private static array $evidence = [];

    protected function setUp(): void
    {
        parent::setUp();

        // Refuse real databases before any migration or fixture writes.
        $this->assertTrue(app()->environment('testing'));
        if (config('database.default') !== 'sqlite') {
            $this->markTestSkipped('This acceptance test swaps in a raw sqlite :memory: PDO handle and cannot run against another driver; '
                ."CI's dedicated MySQL job is covered elsewhere.");
        }
        $this->assertSame(':memory:', config('database.connections.sqlite.database'));
        $this->assertEmpty(config('database.connections.sqlite.url'));
        $initialize = self::$database === null;
        self::$database ??= new PDO('sqlite::memory:');
        DB::connection()->setPdo(self::$database)->setReadPdo(self::$database);
        $this->assertSame('', DB::selectOne('PRAGMA database_list')->file);
        DB::statement('PRAGMA foreign_keys = ON');

        if ($initialize) {
            $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
            $this->assertSame(0, Plot::withTrashed()->count());
            $this->assertSame(0, DeceasedRecord::count());
            $this->seedContext();
        }
    }

    private function seedContext(): void
    {
        foreach (['cemetery_admin', 'engineer'] as $role) {
            User::factory()->create([
                'id' => 'user-acceptance-'.$role, 'name' => 'TEST '.strtoupper($role),
                'email' => $role.'@two-plot.invalid', 'role' => $role, 'is_active' => true,
            ]);
        }
        // Minimal map/block metadata only; the two tests create every grave.
        CemeteryMap::create([
            'id' => 'map-acceptance-two-plot', 'cemetery_id' => self::CEMETERY,
            'name' => 'SYNTHETIC TWO-PLOT ACCEPTANCE', 'lat' => 16.525, 'lng' => 121.1885,
            'boundary_data' => [],
        ]);
        PathNode::create([
            'id' => 'acceptance-gate', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.525, 'lng' => 121.1885, 'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        foreach (['NORTH' => 16.526, 'SOUTH' => 16.524] as $section => $lat) {
            $suffix = strtolower($section);
            Block::create([
                'id' => 'block-acceptance-'.$suffix, 'cemetery_id' => self::CEMETERY,
                'label' => $section, 'section' => $section, 'lat' => $lat, 'lng' => 121.1885,
                'polygon_vertices' => [
                    [$lat - 0.0002, 121.1883], [$lat - 0.0002, 121.1887],
                    [$lat + 0.0002, 121.1887], [$lat + 0.0002, 121.1883],
                ],
            ]);
            PathNode::create([
                'id' => 'acceptance-path-'.$suffix, 'cemetery_id' => self::CEMETERY,
                'lat' => $lat, 'lng' => 121.1885, 'node_type' => 'path', 'is_accessible' => true,
            ]);
            PathConnection::create([
                'id' => 'acceptance-edge-'.$suffix, 'cemetery_id' => self::CEMETERY,
                'from_node_id' => 'acceptance-gate', 'to_node_id' => 'acceptance-path-'.$suffix,
                'distance_weight' => 111,
            ]);
        }
    }

    private function fixture(string $testId): array
    {
        $directory = base_path('tests/Fixtures/two-plot-matching/');
        $manifest = json_decode(file_get_contents($directory.'parsed-imports.json'), true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame($manifest['parser_sha256'], hash_file('sha256', resource_path('js/Components/Admin/ContractImportModal.tsx')),
            'Run node tests/Fixtures/two-plot-matching/prepare.mjs after changing the importer.');
        $fixture = collect($manifest['fixtures'])->firstWhere('test_id', $testId);
        $this->assertNotNull($fixture);
        $this->assertSame($fixture['sha256'], hash_file('sha256', $directory.$fixture['filename']));
        $this->assertCount(1, $fixture['payload']['rows']);

        return $fixture['payload'];
    }

    private function signIn(string $role): void
    {
        $this->actingAs(User::findOrFail('user-acceptance-'.$role));
    }

    private function assertReferenceUnused(string $reference, string $name): void
    {
        $this->assertFalse(Plot::withTrashed()->where('plot_number', $reference)->exists());
        $this->assertFalse(Contract::where('legacy_plot_location', $reference)->exists());
        $this->assertFalse(DeceasedRecord::where('legacy_plot_location', $reference)->orWhere('full_name', $name)->exists());
        $this->signIn('engineer');
        $rows = $this->getJson('/api/plots?cemetery_id='.self::CEMETERY)->assertOk()->json('data');
        $this->assertNotContains($reference, array_column($rows, 'plot_number'));
    }

    private function createGroundPlot(string $testId, string $section): array
    {
        $this->signIn('engineer');
        $payload = [
            'id' => 'plot-'.strtolower($testId), 'plot_number' => 'NMC-'.$section.'-901',
            'section' => $section, 'cemetery_id' => self::CEMETERY,
            'block_id' => 'block-acceptance-'.strtolower($section),
            'lot_type' => 'family', 'lot_view' => 'ground', 'lot_kind' => 'family', 'capacity' => 2,
            'lat' => $section === 'NORTH' ? 16.526 : 16.524, 'lng' => 121.1885,
            'actual_width_m' => 1, 'actual_length_m' => 2, 'width' => 18, 'height' => 30,
        ];
        $bulk = $section === 'SOUTH';
        $response = $this->postJson($bulk ? '/api/plots/bulk' : '/api/plots', $bulk ? ['plots' => [$payload]] : $payload)->assertOk();
        $root = $bulk ? 'data.0' : 'data';
        $response->assertJsonPath($root.'.plot_number', 'NMC-'.$section.'-901')
            ->assertJsonPath($root.'.block_id', 'block-acceptance-'.strtolower($section))
            ->assertJsonPath($root.'.cemetery_id', self::CEMETERY)->assertJsonPath($root.'.lot_view', 'ground');

        return ['data' => $response->json($root), 'auto_matched' => $response->json('auto_matched')];
    }

    private function assertOccupied(string $plotId, string $name, string $section): array
    {
        $plot = Plot::findOrFail($plotId);
        $record = DeceasedRecord::where('full_name', $name)->sole();
        $this->assertSame($plotId, $record->plot_id);
        $this->assertNull($record->contract_id);
        $this->assertNull($record->date_of_death);
        $this->assertTrue($record->historical_occupancy_confirmed);
        $this->assertSame('NMC-'.$section.'-901', $record->legacy_plot_location);
        $this->assertSame(self::CEMETERY, $plot->cemetery_id);
        $this->assertSame('block-acceptance-'.strtolower($section), $plot->block_id);
        $this->assertSame(1, $plot->directDeceasedRecords()->count());
        $this->assertSame(1, $plot->occupant_count);
        $this->assertSame(2, $plot->capacity);
        $this->assertSame(1, $plot->remaining_capacity);
        $this->assertSame('occupied', $plot->computed_status);
        $this->assertSame('occupied', DB::table('plots')->where('id', $plotId)->value('status'));
        $this->assertTrue(Plot::whereKey($plotId)->wherePlotStatus('occupied')->exists());

        $this->signIn('engineer');
        for ($reload = 0; $reload < 2; $reload++) {
            $this->getJson('/api/plots/'.$plotId)->assertOk()
                ->assertJsonPath('data.direct_deceased_records.0.full_name', $name)
                ->assertJsonPath('data.occupancy_summary.occupying_direct_deceased_count', 1)
                ->assertJsonPath('data.occupancy_summary.qualifying_contract_count', 0)
                ->assertJsonPath('data.occupancy_summary.allocated_or_reserved_spaces', 0)
                ->assertJsonPath('data.occupancy_summary.used_capacity', 1)
                ->assertJsonPath('data.occupancy_summary.remaining_capacity', 1)
                ->assertJsonPath('data.computed_status', 'occupied');
        }

        return [
            'plot_number' => $plot->plot_number, 'cemetery_id' => $plot->cemetery_id,
            'block_id' => $plot->block_id, 'deceased_record_id' => $record->id,
            'plot_id' => $plot->id, 'historical_occupancy_confirmed' => true,
            'confirmed_occupants' => 1, 'capacity' => 2, 'remaining_capacity' => 1,
            'computed_status' => $plot->computed_status, 'cached_status' => $plot->status,
        ];
    }

    private function assertPublicMap(string $plotId, string $name, string $section): array
    {
        $this->app['auth']->forgetGuards();
        $search = $this->getJson('/api/plots/search-deceased?q='.rawurlencode($name))->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.plot_id', $plotId)
            ->assertJsonPath('data.0.name', $name)->assertJsonPath('data.0.cemetery_id', self::CEMETERY)
            ->assertJsonPath('data.0.plot_number', 'NMC-'.$section.'-901');
        $detail = $this->getJson('/api/plots/'.$plotId)->assertOk()
            ->assertJsonPath('data.computed_status', 'occupied')->assertJsonPath('data.occupant_count', 1)
            ->assertJsonPath('data.remaining_capacity', 1)->assertJsonPath('data.direct_deceased_records.0.full_name', $name);
        $markers = $this->getJson('/api/plots?cemetery_id='.self::CEMETERY)->assertOk();
        $marker = collect($markers->json('data'))->firstWhere('id', $plotId);
        $this->assertSame('occupied', $marker['computed_status']);
        $this->assertArrayNotHasKey('direct_deceased_records', $marker);
        foreach ([$search, $detail, $markers] as $response) {
            foreach (['client_id', 'contact_number', 'amount_paid', 'balance_remaining', 'contract_number', 'contract_id'] as $private) {
                $this->assertStringNotContainsString('"'.$private.'"', $response->getContent());
            }
        }
        $plot = Plot::findOrFail($plotId);
        $route = $this->getJson('/api/pathfinding/find-path?'.http_build_query([
            'cemetery_id' => self::CEMETERY, 'from' => 'acceptance-gate',
            'to' => ':'.$plot->lat.','.$plot->lng,
        ]))->assertOk()->assertJsonPath('data.reachable', true);
        $nodeIds = array_column($route->json('data.path'), 'nodeId');
        $this->assertSame(['acceptance-gate', 'acceptance-path-'.strtolower($section)], $nodeIds);
        $this->assertSame(2, PathNode::whereIn('id', $nodeIds)->where('cemetery_id', self::CEMETERY)->count());

        return ['search' => 'PASS', 'details' => 'PASS', 'privacy' => 'PASS', 'route_node_ids' => $nodeIds];
    }

    public function test_import_before_engineer_plot_creation_auto_matches_and_updates_occupancy(): string
    {
        $payload = $this->fixture('AUTO-MATCH-001');
        $this->assertReferenceUnused('NMC-NORTH-901', 'TEST NORTH PERSON');
        $this->signIn('cemetery_admin');
        $preview = $this->postJson('/api/import/contracts/preview', $payload)->assertOk()
            ->assertJsonPath('rows.0.result', 'UNMATCHED')
            ->assertJsonPath('rows.0.original_lot_reference', 'NMC-NORTH-901')
            ->assertJsonPath('rows.0.deceased_name', 'TEST NORTH PERSON');
        $this->assertSame(0, DeceasedRecord::count());
        $import = $this->postJson('/api/import/contracts', $payload)->assertOk()
            ->assertJsonPath('created', 1)->assertJsonPath('skipped', 0)
            ->assertJsonPath('matched_deceased', 0)->assertJsonPath('matched_contracts', 0);
        $record = DeceasedRecord::where('full_name', 'TEST NORTH PERSON')->sole();
        $this->assertNull($record->plot_id);
        $this->assertNull($record->contract_id);
        $this->assertSame('NMC-NORTH-901', $record->legacy_plot_location);
        $this->assertTrue($record->historical_occupancy_confirmed);
        $created = $this->createGroundPlot('AUTO-MATCH-001', 'NORTH');
        $this->assertSame([['deceased_record_id' => $record->id, 'assigned' => true, 'plot_number' => 'NMC-NORTH-901']], $created['auto_matched']);
        $id = $created['data']['id'];
        self::$evidence['AUTO-MATCH-001'] = $this->assertOccupied($id, 'TEST NORTH PERSON', 'NORTH') + [
            'preview' => $preview->json('rows.0.result'), 'initially_unassigned' => true,
            'import' => $import->json(), 'auto_matched' => $created['auto_matched'],
            'public_map' => $this->assertPublicMap($id, 'TEST NORTH PERSON', 'NORTH'), 'outcome' => 'PASS',
        ];

        return $id;
    }

    #[Depends('test_import_before_engineer_plot_creation_auto_matches_and_updates_occupancy')]
    public function test_engineer_plot_before_import_auto_matches_and_updates_occupancy(string $northPlotId): void
    {
        $this->assertSame(1, Plot::count());
        $payload = $this->fixture('AUTO-MATCH-002');
        $this->assertReferenceUnused('NMC-SOUTH-901', 'TEST SOUTH PERSON');
        $created = $this->createGroundPlot('AUTO-MATCH-002', 'SOUTH');
        $id = $created['data']['id'];
        $this->assertSame([], $created['auto_matched']);
        $this->getJson('/api/plots/'.$id)->assertOk()->assertJsonPath('data.computed_status', 'available')
            ->assertJsonPath('data.occupant_count', 0)->assertJsonPath('data.remaining_capacity', 2);
        $this->signIn('cemetery_admin');
        $preview = $this->postJson('/api/import/contracts/preview', $payload)->assertOk()
            ->assertJsonPath('rows.0.result', 'MATCHED')->assertJsonPath('rows.0.original_lot_reference', 'NMC-SOUTH-901')
            ->assertJsonPath('rows.0.matched_plot_number', 'NMC-SOUTH-901')
            ->assertJsonPath('rows.0.current_capacity_used', 0)->assertJsonPath('rows.0.projected_capacity_used', 1);
        $this->assertSame(1, DeceasedRecord::count());
        $import = $this->postJson('/api/import/contracts', $payload)->assertOk()
            ->assertJsonPath('created', 1)->assertJsonPath('skipped', 0)
            ->assertJsonPath('matched_deceased', 1)->assertJsonPath('matched_contracts', 0);
        $southEvidence = $this->assertOccupied($id, 'TEST SOUTH PERSON', 'SOUTH') + [
            'preview' => $preview->json('rows.0.result'), 'initial_occupants' => 0, 'initial_status' => 'available',
            'import' => $import->json(), 'auto_matched_on_import' => 1,
            'public_map' => $this->assertPublicMap($id, 'TEST SOUTH PERSON', 'SOUTH'), 'outcome' => 'PASS',
        ];
        $this->assertOccupied($northPlotId, 'TEST NORTH PERSON', 'NORTH');
        $this->assertSame(2, Plot::withTrashed()->count());
        $this->assertSame(2, DeceasedRecord::count());
        foreach (['contracts', 'clients', 'payments', 'burials'] as $table) {
            $this->assertSame(0, DB::table($table)->count());
        }
        $this->assertSame(2, Plot::wherePlotStatus('occupied')->count());
        self::$evidence['AUTO-MATCH-002'] = $southEvidence;
    }

    public static function tearDownAfterClass(): void
    {
        file_put_contents(__DIR__.'/../Fixtures/two-plot-matching/evidence.json', json_encode([
            'database' => 'SQLite :memory: (disposable; no application database used)',
            'browser_executed' => false, 'both_scenarios_passed' => count(self::$evidence) === 2,
            'scenarios' => self::$evidence,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n");
        self::$database = null;
        parent::tearDownAfterClass();
    }
}
