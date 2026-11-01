# Engineering map transfer audit and format

## Phase 1 findings (recorded before implementation)

Line references below refer to the pre-change working tree, not the resulting files.

| Area | File / functions |
| --- | --- |
| Export/API | `routes/web.php:420-422`; `app/Http/Controllers/Api/DataTransferController.php:40-86`: `tableColumns`, `export` |
| Import/API | `DataTransferController.php:88-223`: `import`; `228-250`: `rowsFor`, `filterColumns` |
| Export/UI | `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx:5339-5360`: `handleExportAllData`; Data disclosure at `7458` |
| Import/UI | Same page, `5362-5425`: collection list and `handleImportFilePicked` |
| Separate status export | Same page, `5427-5573`: `handleDownloadCemetery`; `resources/js/Components/Engineer/Navbar.tsx`: `onDownloadCemetery` |
| Separate CAD import | `resources/js/Components/Engineer/CadLayoutImportButton.tsx`: `handleFile`; `resources/js/lib/parseCadLayout.ts`: `parseDxf`, `shapeToPlot`; workspace CAD projection/creation handlers |
| Shared live types | `resources/js/types/index.ts`: `Plot`, `PathNode`, `ReferenceImage`, `PlotConnection`; no dedicated transfer interface existed |
| Live GIS serialization | `resources/js/lib/gisApi.ts`: normalizers and marker CRUD builders; these are live API entities, not transfer files |
| Tests | `tests/Feature/GisMarkerSplitTest.php:226-287`: round trip; `AuditCoverageTest.php:196-216`: audit events; `BlockAssignmentTest.php`: polygon ownership |

The old export root fields were exactly `version`, `exported_at`, `ordinances`, `cemetery_maps`, `path_nodes`, `border_nodes`, `blocks`, `plots`, `path_connections`, `plot_connections`, `reference_images`. Version was 2, time came from `now()->toIso8601String()`, and every entity collection was populated from an unscoped `Model::all()` using the whitelists below. Reference-image export additionally populated `image_data` (base64 file bytes) and `image_mime` (file MIME type) when a local image existed.

The exact old export/import row whitelists (`DataTransferController::tableColumns`, lines 43-52) were:

```php
return [
            'cemetery_maps' => ['id', 'name', 'description', 'boundary_data', 'image', 'lat', 'lng', 'location', 'zoom', 'cemetery_id', 'created_by'],
            'path_nodes' => ['id', 'lat', 'lng', 'node_label', 'is_accessible', 'cemetery_id', 'node_type', 'rotation', 'width', 'height', 'color'],
            'border_nodes' => ['id', 'cemetery_id', 'section', 'border_type', 'label', 'sequence', 'lat', 'lng', 'width', 'height', 'rotation', 'color'],
            'blocks' => ['id', 'cemetery_id', 'border_id', 'label', 'section', 'lat', 'lng', 'polygon_vertices', 'color', 'capacity', 'notes'],
            'plots' => ['id', 'plot_number', 'name', 'section', 'lat', 'lng', 'lot_type', 'lot_kind', 'lot_view', 'stacks_count', 'actual_width_m', 'actual_length_m', 'actual_area_sqm', 'ordinance_price', 'ordinance_reference', 'ordinance_id', 'capacity', 'status', 'price', 'nearest_path_node_id', 'notes', 'width', 'height', 'rotation', 'color', 'cemetery_id', 'block_id', 'lease_started_at', 'lease_expires_at', 'last_renewed_at'],
            'ordinances' => ['id', 'name', 'start_year', 'end_year', 'new_lot_fee', 'individual_rate_per_year', 'individual_decade_rate', 'family_rate_per_sqm', 'is_active'],
            'apartment_stacks' => ['id', 'plot_id', 'stack_number', 'space_number', 'capacity', 'status', 'deceased_name', 'deceased_names', 'burial_date', 'ordinance_price', 'ordinance_id'],
            'path_connections' => ['id', 'cemetery_id', 'from_node_id', 'to_node_id', 'distance_weight', 'pathway_name'],
            'plot_connections' => ['id', 'cemetery_id', 'from_plot_id', 'to_plot_id'],
            'reference_images' => ['id', 'cemetery_id', 'name', 'image_path', 'center_lat', 'center_lng', 'width_m', 'height_m', 'rotation', 'opacity', 'locked', 'visible', 'z_index', 'flip_horizontal', 'flip_vertical'],
        ];
    }
```

Import required `data`, integer `data.version`, and `data.plots` as a required array (which rejected empty maps). Optional nullable arrays were `cemetery_maps`, `ordinances`, `apartment_stacks`, `path_nodes`, `border_nodes`, `blocks`, `path_connections`, `plot_connections`, `reference_images`. `rowsFor` skipped rows without IDs; `filterColumns` read only the fields above. `image_data`/`image_mime` were read by the restore loop but inadvertently stripped by that whitelist. Import globally deleted both connection collections and recomputed block ownership across every cemetery.

Cemetery identifier occurrences in the transfer path: whitelist lines 43-52 copied `cemetery_id` on maps, path nodes, borders, blocks, plots, both edge kinds and reference images. Import trusted those values; its path-edge ownership recovery at lines 160-179 read endpoint cemetery IDs for edges missing ownership. The JSON UI supplied no context. The separate GeoJSON export emitted `cemetery_id` on plot properties (5455), boundary properties (5521), edge properties (5547), and the root (5555). Other workspace `cemeteryId`/`cemetery_id` references load/save live records and must remain.

Relationships: `Block::plots()` / `plots.block_id` express plot ownership, but `BlockAssignment` authoritatively derives it from polygon containment. Paths, entrances (`path_nodes.node_type=entrance`) and reference images are independent cemetery-owned collections with no block FK. Blocks can reference cemetery border geometry via `border_id`. Plot types are single/family/apartment, with independent individual/family business kinds and single/ground/apartment views. Apartment stack counts are plot fields; occupancy stack records are separate inventory records.

Conservative assumptions: select plots and nodes by block polygon containment; select reference images by their center point, not footprint overlap. Do not traverse graph edges into unselected blocks. Keep only relationships whose endpoints survive selection. No selection means the entire current map, including entities outside all blocks; explicit empty selection means no entities. Keep the separate GeoJSON status report's boundary/report function while removing its cemetery identifiers. Do not alter CAD drawing import.

Risks identified: global import overwrites unrelated maps; source cemetery ownership is not portable; relationships can become dangling after selection; legacy files carry cemetery metadata and unrelated global inventory; image bytes were not restored. Different maps can have colliding entity IDs. There was no shared portable-file schema to preserve.

## Implemented portable format (version 3)

`GET /api/cemetery-data/export?cemetery_id=<current>` exports all entities in that map. Add repeated `block_ids[]=<id>` query parameters for selected blocks. Programmatic callers may pass an explicit empty `block_ids` array to export nothing; omission means all. Foreign/unknown block IDs return 422.

The API request's `cemetery_id` is context, **outside the file**. Both endpoints require it. The workspace supplies the active cemetery. `default-himlayan` represents the unassigned/null ownership bucket, consistent with workspace plot grouping.

Version 3 requires the updated importer: an older importer does not understand nested routing relationships. The former global, all-cemeteries backup behavior is now scoped to the requested current map.

The file root is exactly:

```json
{
  "version": 3,
  "exported_at": "ISO timestamp",
  "blocks": [],
  "path_nodes": [],
  "plots": [],
  "reference_images": []
}
```

Rows have map-local IDs and whitelisted map fields. No cemetery identifier, cemetery metadata record, border record, ordinance record/ID or occupancy-stack collection is exported. Plot kind/view/dimensions, stack count and existing business snapshots remain intact. Blocks carry polygons. Path-node rows include entrances. Reference images embed bytes and MIME type, without source filesystem paths.

Routing is nested relationship data, not additional root entity collections:

- `path_nodes[].connections`: outgoing path edges (`from_node_id`, `to_node_id`, `distance_weight`, `pathway_name`, local edge ID).
- `path_nodes[].plot_connections`: outgoing adjacency edges for mixed node/plot endpoints.
- `plots[].connections`: outgoing adjacency edges (`from_plot_id`, `to_plot_id`, local edge ID).

Both endpoints of every exported edge must be present in the file. Excluded nearest-path-node and block references are nulled. Plot block ownership is recomputed on import.

`POST /api/cemetery-data/import` accepts `{ "cemetery_id": "destination", "data": <file> }`. Whitelists strip stray `cemeteryId`/`cemetery_id` at every entity/relationship level; every persisted entity receives request context. Legacy version 1/2 files and their top-level connection arrays remain accepted. Legacy cemetery maps, borders, ordinances and apartment occupancy-stack collections are ignored. IDs already owned by another cemetery return 422 atomically; they are not silently moved. Clear/remap such colliding IDs before intentionally copying an existing map into another map in the same database.

Import upserts records and replaces outgoing connections only for imported entities in the destination, preserving other blocks and other maps. Edge IDs are regenerated to avoid collisions; topology and weights remain. New reference images require embedded bytes; a missing source image file cannot be recreated from its old path. Existing images without embedded bytes retain their current image path. A legacy global backup that contains invalid/dangling graph endpoints or cross-cemetery entity-ID conflicts is rejected rather than silently importing unrelated map records.

## Changed files

- `app/Http/Controllers/Api/DataTransferController.php`: scoped portable serialization, selection, validation, destination ownership, nested relationships, image restore and partial import.
- `app/Support/BlockAssignment.php`: public point-membership helper reusing the authoritative polygon normalization/ray cast.
- `resources/js/Components/Engineer/MapTransferControls.tsx`: extracted Data-menu controls, block checkboxes, export-selected/export-all and destination-aware import.
- `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx`: mounts controls and removes cemetery IDs from GeoJSON status output; preserves pre-existing workspace edits.
- `.dockerignore`: excludes the host storage junction; the Linux runtime recreates its own link (required after Docker verification exposed an ENOENT build failure).
- `package.json`: includes the new component in lint coverage; preserves pre-existing script/dependency edits.
- `tests/Feature/MapDataTransferTest.php`: portable schema, every plot kind, selection, image/graph round trip, legacy import, isolation and validation regressions.
- `tests/Feature/GisMarkerSplitTest.php`: updates the existing round trip for portable entities and explicit context.
- `tests/Feature/AuditCoverageTest.php`: supplies explicit request context to existing audit checks.
- `docs/engineering-map-transfer.md`: this audit, format, compatibility decisions and verification record.

## Verification

- Host PHP (explicit Windows binary because WSL has no `/usr/bin/php`): 56 relevant PHP tests passed, 362 assertions (`MapDataTransferTest`, `GisMarkerSplitTest`, `AuditCoverageTest`, `BlockAssignmentTest`).
- `npm test`: 29 passed across 2 test files.
- `npm run typecheck`: passed.
- `npm run lint`: passed with zero warnings.
- `npm run build`: browser and self-contained SSR production bundles passed.
- Docker: initial build failed on the pre-existing Windows `public/storage` junction (`ENOENT /app/public/storage`); excluded that local link from the Docker context. The rebuilt image passed and `docker compose up -d web` succeeded. `/up` and `/` returned HTTP 200; unauthenticated map export returned HTTP 401 as expected.
- `git diff --check`: passed.

No staging, branch creation, commit, push or PR commands were run. Existing unrelated working-tree edits were preserved.
