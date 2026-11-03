# Block & Border Tools — Technical Documentation

> Detailed reference for the Block (key `6`) and Border (key `7`) tools in the Engineer Workspace.

---

## Table of Contents

1. [Overview](#overview)
2. [Block Tool](#block-tool)
   - [Purpose](#block-purpose)
   - [Creation (Polygon Drawing)](#block-creation)
   - [Naming Convention](#block-naming)
   - [Color Assignment](#block-colors)
   - [Rendering](#block-rendering)
   - [Persistence](#block-persistence)
   - [Geometry & Centroid](#block-dimensions)
   - [Drag Behavior](#block-drag)
   - [Section Assignment (Child Plots)](#block-section-assignment)
   - [Renaming](#block-renaming)
   - [Capacity](#block-capacity)
   - [Sub-Layer Visibility](#block-sublayer)
3. [Border Tool](#border-tool)
   - [Purpose](#border-purpose)
   - [Creation](#border-creation)
   - [Naming Convention](#border-naming)
   - [Rendering](#border-rendering)
   - [Persistence](#border-persistence)
   - [Boundary Polygon](#border-polygon)
   - [Drag Behavior](#border-drag)
   - [Connection Management](#border-connections)
   - [Auto-Save Boundary](#border-auto-save)
4. [Interaction Rules](#interaction-rules)
   - [Block-Boundary Containment](#block-boundary)
   - [Drag Boundary Clamp](#drag-boundary-clamp)
   - [Connection Restrictions](#connection-restrictions)
5. [Layer Membership](#layer-membership)
6. [GeoJSON Export](#geojson-export)
7. [Keyboard Shortcuts](#keyboard-shortcuts)

---

## 1. Overview <a name="overview"></a>

The Block and Border tools are **GIS infrastructure markers** — they do not represent individual burial plots. Instead they define structural elements of the cemetery map:

| Tool | Shortcut | Category | Database Table | Purpose |
|------|----------|----------|----------------|---------|
| **Block** | `6` | Polygon | `border_nodes` (`border_type = 'block_border'`) | Arbitrary polygon containers that group burial plots |
| **Border** | `7` | Polygon | `border_nodes` (`border_type = 'cemetery_boundary'`) | Sequential nodes defining the cemetery perimeter polygon |

Both tools are part of the **Polygon** layer group (alongside each other). They share the same underlying persistence table (`border_nodes`) but serve fundamentally different roles.

---

## 2. Block Tool <a name="block-tool"></a>

### 2.1 Purpose <a name="block-purpose"></a>

A **Block** is a named polygon zone on the cemetery map. It acts as a visual container — burial plots placed inside a block inherit the block's name as their `section` and `plot_number` prefix. For example, placing a Standard plot inside block "A-1" produces a plot numbered "A-1-1".

Blocks are organizational, not burial slots. They have no occupancy, no contracts, and no deceased records. They exist purely to visually group and label regions of the cemetery.

### 2.2 Creation (Polygon Drawing) <a name="block-creation"></a>

**Blocks are created by clicking vertices on the map to draw an arbitrary polygon shape.** The polygon can be any shape — rectangles, L-shapes, irregular zones — providing maximum flexibility for cemetery layout.

```
Workflow:
1. Press [6] or click the Block tool in the toolbar
2. Click on the map to place the first vertex
3. Each subsequent click adds another vertex
4. A dashed preview line follows the mouse showing the edges
5. Double-click or click near the first vertex to close and finish the polygon
6. Press [Escape] at any time to cancel and discard the polygon
```

**Technical flow:**

1. First click: records `[lat, lng]` into `drawingVertices` state array
2. Mouse move: updates `drawingMouseLatLng` for the preview edge from last vertex to cursor
3. Subsequent clicks: appends vertex to `drawingVertices`
4. Closing detection: if the click is within 12px (screen pixels) of the first vertex, the polygon auto-closes
5. Double-click: dispatches `block-polygon-finish` custom event, triggers `finishBlockPolygon()`
6. `finishBlockPolygon()` computes the centroid of all vertices and places the block there

**Completion flow in `finishBlockPolygon()`:**

```typescript
1. Compute centroid from all vertices via computeCentroid()
2. Check boundary containment — centroid must be inside active cemetery boundary
3. Compute default block name (A-1, A-2, ..., Z-9)
4. Assign rotating block color
5. Create optimistic Plot with polygon_vertices array
6. Persist to server via createGisMarker()
7. Swap temp ID with server ID on success
```

**Escape to cancel:**

```typescript
// Keyboard handler
if (e.key === 'Escape' && activeGisTool === 'block' && isDrawingPolygon) {
  setDrawingVertices([]);
  setDrawingMouseLatLng(null);
  return;
}
```

**Closing proximity detection:**

```typescript
// MapEventsCapture click handler for block tool
if (drawingVertices.length >= 3 && !isDoubleClickRef.current) {
  const mapEl = mapRef.current?.getContainer();
  if (mapEl) {
    const firstPoint = map.latLngToContainerPoint(drawingVertices[0]);
    const dist = Math.sqrt(
      Math.pow(event.originalEvent.clientX - mapEl.getBoundingClientRect().left - firstPoint.x, 2) +
      Math.pow(event.originalEvent.clientY - mapEl.getBoundingClientRect().top - firstPoint.y, 2)
    );
    if (dist < 12) {  // Close to first vertex → finish polygon
      finishBlockPolygon();
      return;
    }
  }
}
```

### 2.3 Naming Convention <a name="block-naming"></a>

Blocks use an **alphanumeric scheme** that cycles through letter-number pairs:

```
A-1, A-2, A-3, ..., A-9, B-1, B-2, ..., B-9, C-1, ...
```

**Algorithm:**

```typescript
const blockCount = existingBlocks.length; // blocks already placed in this cemetery
const letterCode = String.fromCharCode(65 + (Math.floor(blockCount / 9) % 26)); // A-Z
const numberCode = (blockCount % 9) + 1;                                        // 1-9
const defaultBlockName = `${letterCode}-${numberCode}`;
```

- Letter cycles every 9 blocks (A through Z, then wraps)
- Number resets to 1 after every 9 blocks
- Both `plot_number` and `section` are set to `defaultBlockName`

### 2.4 Color Assignment <a name="block-colors"></a>

Each block is assigned a color from a rotating palette:

```typescript
const BLOCK_COLORS = [
  '#facc15', // 1. Yellow
  '#3b82f6', // 2. Blue
  '#22c55e', // 3. Green
  '#a855f7', // 4. Purple
  '#f97316', // 5. Orange
  '#ec4899', // 6. Pink
  '#06b6d4', // 7. Cyan
  '#ef4444', // 8. Red
];

const assignedColor = BLOCK_COLORS[blockCount % BLOCK_COLORS.length];
```

Colors cycle: Yellow → Blue → Green → Purple → Orange → Pink → Cyan → Red → Yellow → ...

### 2.5 Rendering <a name="block-rendering"></a>

Blocks with `polygon_vertices` are rendered as **Leaflet `<Polygon>` elements** — an interactive polygon overlay with a dashed border, semi-transparent fill, and the block name label at the centroid:

```typescript
// Blocks with polygon_vertices → render as interactive Polygon
if (plot.lot_type === 'block' && plot.polygon_vertices && plot.polygon_vertices.length >= 3) {
  return (
    <React.Fragment key={plot.id}>
      <Polygon
        positions={plot.polygon_vertices}
        pathOptions={{
          color: isSelected ? '#3b82f6' : blockColor,
          weight: isSelected ? 3 : 2.5,
          dashArray: isSelected ? undefined : '6, 4',
          fillColor: blockColor,
          fillOpacity: isSelected ? 0.2 : 0.12,
        }}
        interactive={!isPolygonLocked}
      />
      {/* Block name label at centroid */}
      <Marker position={centroid} icon={L.divIcon({ ... })} interactive={false} />
      {/* Vertex handles when selected */}
      {isSelected && !isPolygonLocked && polygon_vertices.map((v, idx) => (
        <Marker position={v} draggable={true} ... />
      ))}
    </React.Fragment>
  );
}
```

**Visual characteristics (Polygon overlay):**

| Property | Value |
|----------|-------|
| Border style | `2.5px dashed` (unselected) / `3px solid` (selected) |
| Border color | Assigned block color (default `#facc15`) / `#3b82f6` (selected) |
| Background | Color at 12% opacity (unselected) / 20% opacity (selected) |
| Label | Block name (e.g. "A-1") centered at polygon centroid |
| Label color | `#9ca3af` (slate-400), 900 weight, uppercase |
| Label font | 13px, letter-spacing 0.08em, text-shadow |

**When selected:**
- A draggable circle marker appears at each vertex
- Click the block name, interior or border to select it; the border has a wider invisible click target
- Once selected, click a block edge to insert and select a vertex, then drag its handle to reshape the border
- Drag the selected block's interior to move the whole outline without panning the map
- Dragging a vertex updates the polygon shape in real-time
- On dragend, the server is updated with new vertices and centroid

**Render order:** Blocks render at z-order **1** (behind plots at z-order 4):

```typescript
const order = { border: 0, block: 1, entrance: 2, path: 3, point: 3, standard: 4, apartment: 4, family: 4, ground: 4 };
```

This ensures plots always have higher click priority than blocks — clicking a plot inside a block selects the plot, not the block.

**Selection priority:** Blocks render in a lower DOM position than plot markers, giving plots natural click priority. When Polygon layer is locked, blocks become non-interactive (`interactive={false}`) and all mouse events pass through to the plots underneath.

### 2.6 Persistence <a name="block-persistence"></a>

Blocks are stored in the **`border_nodes`** database table (NOT `plots`), with `border_type = 'block_border'`.

```typescript
// gisApi.ts — borderNodePayload
border_type: plot.lot_type === 'block' ? 'block_border'
  : (plot.section && plot.section !== 'A' ? 'section_border' : 'cemetery_boundary'),
```

**Fields saved to `border_nodes`:**

| Column | Value |
|--------|-------|
| `cemetery_id` | The active cemetery |
| `section` | Block name (e.g. "A-1") |
| `border_type` | `'block_border'` |
| `label` | Block name (e.g. "A-1") |
| `lat` / `lng` | Centroid coordinates (computed from polygon vertices) |
| `width` | `null` (no longer used for polygon blocks) |
| `height` | `null` (no longer used for polygon blocks) |
| `rotation` | `null` |
| `color` | Assigned color hex |
| `polygon_vertices` | JSON array of `[lat, lng]` pairs defining the polygon shape |

**Optimistic creation flow:**

1. A temporary ID (`plot-new-{timestamp}-{random}`) is created immediately
2. The block appears on the map instantly
3. A background POST to `/api/border-nodes` persists the data
4. On success, the temp ID is swapped with the real server ID
5. On failure, the block is removed from the local state

### 2.7 Geometry & Centroid <a name="block-dimensions"></a>

Polygon blocks are defined entirely by their `polygon_vertices` array. The centroid is computed as the arithmetic mean of all vertices:

```typescript
const computeCentroid = (vertices: Array<[number, number]>): [number, number] => {
  if (vertices.length === 0) return [FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG];
  const sumLat = vertices.reduce((s, v) => s + v[0], 0);
  const sumLng = vertices.reduce((s, v) => s + v[1], 0);
  return [sumLat / vertices.length, sumLng / vertices.length];
};
```

The centroid is used as the block's `lat`/`lng` position for server persistence and for the block label marker position.

**Point-in-block detection** (for plot adoption) uses a ray-casting algorithm against the polygon vertices:

```typescript
// isPointInBlockBox checks polygon_vertices first (ray-casting), then falls back to width/height rectangle
if (plot.polygon_vertices && plot.polygon_vertices.length >= 3) {
  return isPointInPolygon([lat, lng], plot.polygon_vertices);
}
// Fallback for legacy blocks without polygon_vertices
// ... width/height rectangle check ...
```

### 2.8 Drag Behavior <a name="block-drag"></a>

Blocks with `polygon_vertices` use **vertex-based editing** rather than marker dragging. When a polygon block is selected:

1. **Vertex handles appear** — blue circle markers at each polygon vertex
2. **Dragging a vertex** updates the polygon shape in real-time
3. **On dragend**, the server is updated with new vertices and a recalculated centroid
4. **Layer lock check:** If the Polygon layer is locked, vertex handles are not shown and the polygon is non-interactive

Legacy blocks without `polygon_vertices` still use standard marker drag behavior:

1. **Layer lock check:** If the Polygon layer is locked, dragging is prevented
2. **Boundary clamp:** Blocks must stay inside the cemetery boundary polygon during drag
3. **Multi-select drag:** If multiple blocks are selected, all move together
4. **Undo support:** Drag start pushes to the undo stack

### 2.9 Section Assignment (Child Plots) <a name="block-section-assignment"></a>

When a **regular plot** (Standard, Apartment, Ground) is placed inside a block's bounds (either by placement or drag), it automatically adopts the block's name:

```typescript
// On placement — inside addPlotAtLocation
const containingBlock = existingBlocks.find((b) =>
  isPointInBlockBox(latlng.lat, latlng.lng, b, map, zoomLevel)
);
if (containingBlock) {
  finalSec = containingBlock.plot_number;
  const plotsInBlockCount = plots.filter(
    (p) => p.section === containingBlock.plot_number && p.lot_type !== 'block'
  ).length;
  finalPlotNumber = `${containingBlock.plot_number}-${plotsInBlockCount + 1}`;
}
```

**Example:** Placing a Standard plot inside block "A-1" when there are already 2 plots inside:
- `section` → `"A-1"`
- `plot_number` → `"A-1-3"`

**On drag-out:** When a plot is dragged out of a block, it reverts to its default section:

```typescript
const defaultSectionForLotType = (lotType: Plot['lot_type']): string => {
  if (lotType === 'apartment') return 'C';
  if (lotType === 'family') return 'B';
  return 'A';
};

// If dragged out of a block and section matches old block name
const isBlockSection = draggedBlocks.some((b) => b.plot_number === p.section);
if (isBlockSection && p.section !== defaultSection) {
  sectionUpdates.set(p.id, defaultSection);
}
```

### 2.10 Renaming <a name="block-renaming"></a>

Blocks can be renamed via a context menu. Renaming cascades to all child plots:

```typescript
const renameBlock = (blockId: string, newName: string) => {
  const oldName = targetBlock.plot_number;

  setPlots((prev) =>
    prev.map((p) => {
      // Update the block itself
      if (p.id === blockId) {
        return { ...p, plot_number: newName, section: newName };
      }
      // Update child plots
      if (p.lot_type !== 'block' && (p.section === oldName || isPointInBlockBox(...))) {
        const numSuffix = p.plot_number.includes('-') ? p.plot_number.split('-').pop() : p.plot_number;
        return { ...p, section: newName, plot_number: `${newName}-${numSuffix}` };
      }
      return p;
    })
  );
};
```

**Example:** Renaming "A-1" to "X-5":
- Block: `"A-1"` → `"X-5"`
- Child plot: `"A-1-3"` → `"X-5-3"`
- Child section: `"A-1"` → `"X-5"`

### 2.11 Capacity <a name="block-capacity"></a>

Blocks have a default capacity of **100** on optimistic creation:

```typescript
if (tool === 'block') {
  capacity = 100;
}
```

However, blocks stored in `border_nodes` are normalized to capacity **1** on reload:

```typescript
// normalizeBorderNode in gisApi.ts
capacity: 1,
```

Blocks do **not** track occupancy — they are purely visual containers. The `capacity` field on blocks is not used for contract-driven occupancy calculations.

### 2.12 Sub-Layer Visibility <a name="block-sublayer"></a>

Block visibility is controlled by the **Polygon** layer's `block` sub-layer toggle:

```typescript
// Rendering filter
if (plot.lot_type === 'block' && !ws.layerVisibility.polygonSub.block) return false;
```

Toggling the Block sub-layer in the Layers panel hides/shows all block markers. The master Polygon layer toggle also affects blocks (hiding Polygon hides both blocks and borders).

---

## 3. Border Tool <a name="border-tool"></a>

### 3.1 Purpose <a name="border-purpose"></a>

**Border nodes** are sequential points that define the cemetery boundary polygon. When 3+ border nodes exist, they form a closed polygon overlay on the map that:

- Defines the legal boundary of the cemetery
- Constrains where plots can be placed (nothing can be placed outside)
- Constrains where plots can be dragged (nothing can leave the boundary)
- Is persisted as a GeoJSON `FeatureCollection` with a `Polygon` geometry

Border nodes are **green circles** connected by dashed lines, visible only in the Engineer workspace.

### 3.2 Creation <a name="border-creation"></a>

Border nodes are placed by **simple map click** (unlike blocks which require marquee drag):

```typescript
// handleMapClick — 'border' IS in the allowed tools list
if (ws.mode === 'place' && ['standard', 'apartment', 'ground', 'entrance', 'point', 'border'].includes(tool) && ws.isToolVisible(tool)) {
  await addPlotAtLocation(tool, latlng);
}
```

**Workflow:**

1. Press `7` or click the Border tool in the toolbar
2. Click on the map to place a border node
3. Each subsequent click adds another node
4. Connections between sequential nodes are automatically rebuilt
5. When 3+ nodes exist, the boundary polygon is rendered

**Creation parameters:**

```typescript
if (tool === 'border') {
  sec = 'E';
  lotType = 'border';
  capacity = 1;
  price = 20000;
  actualW = undefined;
  actualL = undefined;
}
```

### 3.3 Naming Convention <a name="border-naming"></a>

Border nodes use the format `E-{N}` where N is a sequential number:

```typescript
let finalPlotNumber = tool === 'border' ? `E-${nextBorderNumber(plots, activeCemeteryId)}` : ...;

const nextBorderNumber = (plots: Plot[], cemeteryId: string): number => {
  const borders = plots.filter(
    (p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId
  );
  const max = borders.reduce((m, p) => Math.max(m, getBorderSeqNumber(p)), 0);
  return max + 1;
};
```

Examples: `E-1`, `E-2`, `E-3`, ...

### 3.4 Rendering <a name="border-rendering"></a>

Border nodes are rendered as **green circles**:

```typescript
if (lotType === 'border') {
  icon = L.divIcon({
    className: 'custom-engineer-plot-marker',
    html: `<div style="
      background-color: #10b981;
      border-radius: 50%;
      border: 2.5px solid #047857;
      box-shadow: 0 0 8px #10b981;
      cursor: pointer;
      ${styleStr}
    "></div>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h / 2],
  });
}
```

**Visual characteristics:**

| Property | Value |
|----------|-------|
| Fill color | `#10b981` (emerald-500) |
| Border | `2.5px solid #047857` (emerald-700) |
| Box shadow | `0 0 8px #10b981` (glow effect) |
| Shape | Circle (`border-radius: 50%`) |
| Size | 2m × 2m (default) |

**Render order:** Border nodes render at z-order **2** (above blocks and regular plots, below path/entrance nodes):

```typescript
const order = { block: 0, standard: 1, apartment: 1, family: 1, ground: 1, border: 2, path: 3, entrance: 3, point: 3 };
```

### 3.5 Persistence <a name="border-persistence"></a>

Border nodes are stored in the **`border_nodes`** table with `border_type = 'cemetery_boundary'` (or `'section_border'` if the section is not the default 'A').

```typescript
border_type: plot.lot_type === 'block' ? 'block_border'
  : (plot.section && plot.section !== 'A' ? 'section_border' : 'cemetery_boundary'),
```

**Fields saved:**

| Column | Value |
|--------|-------|
| `cemetery_id` | Active cemetery |
| `section` | `'E'` |
| `border_type` | `'cemetery_boundary'` or `'section_border'` |
| `label` | `E-{N}` |
| `lat` / `lng` | Node coordinates |
| `width` | `null` |
| `height` | `null` |
| `rotation` | `null` |
| `color` | `null` |

### 3.6 Boundary Polygon <a name="border-polygon"></a>

When 3+ border nodes exist, they form a boundary polygon:

```typescript
const getActiveBoundaryPolygon = (
  plots: Plot[],
  activeCemeteryId: string,
  polygonCoords: [number, number][]
): [number, number][] => {
  const activeBorders = plots.filter(
    (p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
  );
  if (activeBorders.length >= MIN_BORDER_PLOTS) {  // MIN_BORDER_PLOTS = 3
    return sortBorderPlotsByPlacement(activeBorders).map(
      (p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG]
    );
  }
  // Fallback to manually drawn polygon coords
  if (activeBorders.length === 0 && polygonCoords.length >= MIN_POLYGON_POINTS) {
    return polygonCoords;
  }
  return [];
};
```

**Rendering the polygon:**

```typescript
// When border nodes exist (≥3)
borderPlots.length >= 3 → renders dashed green <Polygon> + <Polyline> outline

// When no border nodes exist but manual polygon coords exist
polygonCoords.length >= 3 → renders solid green <Polygon> with fill
```

**Polygon overlay styles:**

| Condition | Fill | Stroke | Dash |
|-----------|------|--------|------|
| From border nodes (≥3) | `#10b981` at 25% opacity | `#059669` solid, 3.5px | `4, 8` dashed |
| From manual polygon | `#10b981` at 25% opacity | `#059669` solid, 3.5px | `4, 8` dashed |

### 3.7 Drag Behavior <a name="border-drag"></a>

Border nodes have **special drag rules** different from regular plots:

**1. Border nodes are exempt from the "stay inside boundary" check:**

```typescript
const primaryIsBorder = plot.lot_type === 'border';
let allowMove = primaryIsBorder || boundary.length < 3 || isPointInPolygon(proposed, boundary);
// primaryIsBorder = true → allowMove starts as true (skip containment check)
```

**2. But dragging a border node must NOT eject other assets:**

```typescript
if (allowMove && primaryIsBorder) {
  const proposedPolygon = getProposedBoundaryPolygon(plots, activeCemeteryId, plot.id, proposed);
  if (proposedPolygon.length >= 3) {
    const anyAssetEjected = plots.some((p) => {
      if (p.lot_type === 'border') return false;
      // Check if any non-border asset would go from inside → outside
      const wasInside = oldBoundary.length < 3 || isPointInPolygon([assetLat, assetLng], oldBoundary);
      const willBeInside = isPointInPolygon([assetLat, assetLng], proposedPolygon);
      return wasInside && !willBeInside;
    });
    if (anyAssetEjected) {
      allowMove = false;  // Reject the drag
    }
  }
}
```

**3. The boundary polygon updates in real-time during drag:**

```typescript
const getProposedBoundaryPolygon = (
  plots, activeCemeteryId, movedBorderId, proposed
): [number, number][] => {
  return sortBorderPlotsByPlacement(activeBorders).map((p) =>
    p.id === movedBorderId ? proposed : [p.lat, p.lng]
  );
};
```

### 3.8 Connection Management <a name="border-connections"></a>

When a new border node is placed, connections between all border nodes are rebuilt:

```typescript
if (tool === 'border') {
  const existingBorders = updatedPlots.filter((p) => p.lot_type === 'border');
  const allBorders = existingBorders;

  // Need ≥3 borders for a valid polygon
  if (allBorders.length >= 3) {
    setNeedsBorderNode(false);
  }

  // Remove old border connections, keep non-border connections
  const nonBorderConnections = connections.filter(c => {
    const f = updatedPlots.find(p => p.id === c.fromId);
    const t = updatedPlots.find(p => p.id === c.toId);
    return !(f?.lot_type === 'border' && t?.lot_type === 'border');
  });

  // Build new sequential connections (including closing the loop)
  if (allBorders.length >= 2) {
    const sorted = sortBorderPlotsByPlacement(allBorders);
    const newBorderConns = [];
    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      const next = sorted[(i + 1) % sorted.length];  // wraps to first
      newBorderConns.push({
        id: `conn-border-${Date.now()}-${i}`,
        fromId: curr.id,
        toId: next.id,
        cemetery_id: activeCemeteryId,
      });
    }
    setConnections([...nonBorderConnections, ...newBorderConns]);
    setPolygonCoords(sorted.map((b) => [b.lat, b.lng]));
  }
}
```

**Connection behavior:**

- Border nodes connect **only to other border nodes** (enforced in `handlePlotClickForConnection`)
- Other node types **cannot** connect to border nodes
- Connections are sequential: E-1 → E-2 → E-3 → ... → E-1 (closed loop)
- Sorting is by the sequential number in the name (E-1 < E-2 < E-10)

### 3.9 Auto-Save Boundary <a name="border-auto-save"></a>

The boundary polygon is automatically saved to the server whenever `polygonCoords` change:

```typescript
useEffect(() => {
  const key = activeCemeteryId + ':' + JSON.stringify(polygonCoords);
  if (boundaryCemeteryRef.current !== activeCemeteryId) {
    boundaryCemeteryRef.current = activeCemeteryId;
    lastBoundaryKeyRef.current = key;
    return;  // Skip initial cemetery load
  }
  if (key === lastBoundaryKeyRef.current) return;  // No change
  lastBoundaryKeyRef.current = key;
  if (polygonCoords.length < 3) return;  // Need ≥3 points for polygon

  // Debounce at 1200ms
  boundarySaveTimerRef.current = setTimeout(() => {
    handleSaveBoundary();
  }, 1200);
}, [polygonCoords, activeCemeteryId]);
```

**The save API call:**

```typescript
const handleSaveBoundary = async () => {
  const parsedJson = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { name: cemeteryName, location },
      geometry: {
        type: 'Polygon',
        coordinates: [polygonCoords.map((c) => [c[1], c[0]])],  // [lng, lat]
      },
    }],
  };

  const res = await window.axios.post('/api/cemetery-map', {
    name: cemeteryName,
    description,
    boundary_data: parsedJson,
    cemetery_id: activeCemeteryId,
    lat: currentCemetery?.center?.[0],
    lng: currentCemetery?.center?.[1],
    location: currentCemetery?.location,
    zoom: currentCemetery?.zoom,
  });
};
```

---

## 4. Interaction Rules <a name="interaction-rules"></a>

### 4.1 Block-Boundary Containment <a name="block-boundary"></a>

**Blocks must be placed inside the boundary:**

```typescript
// Inside addPlotAtLocation
if (activePolygonCheck.length >= 3 && tool !== 'border') {
  const isInside = isPointInPolygon([latlng.lat, latlng.lng], activePolygonCheck);
  if (!isInside) {
    alert('Cannot place plot outside the created cemetery border perimeter.');
    return;
  }
}
```

The `tool !== 'border'` guard means border nodes are exempt — they can be placed anywhere. Everything else (including blocks) must be inside.

**Duplicate blocks also check containment:**

```typescript
const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
if (boundary.length >= 3 && targets.some((t) => !isPointInPolygon([t.lat, t.lng], boundary))) {
  alert('Cannot place duplicate outside the cemetery boundary.');
  return;
}
```

### 4.2 Drag Boundary Clamp <a name="drag-boundary-clamp"></a>

**All non-border assets must stay inside during drag:**

```typescript
// During drag
const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
const primaryIsBorder = plot.lot_type === 'border';
const proposed: [number, number] = [startPos.lat + deltaLat, startPos.lng + deltaLng];
let allowMove = primaryIsBorder || boundary.length < 3 || isPointInPolygon(proposed, boundary);
```

| Asset type | Can move freely? | Must stay inside boundary? |
|------------|-----------------|---------------------------|
| Border node | Yes (but can't eject others) | No |
| Block | No | Yes |
| Standard/Apartment/Ground | No | Yes |
| Entrance/Path/Point | No | Yes |

**On dragend, non-border assets are verified:**

```typescript
if (activePolygon.length >= 3 && plot.lot_type !== 'border') {
  const isInside = isPointInPolygon([currentPos.lat, currentPos.lng], activePolygon);
  if (!isInside) {
    marker.setLatLng([startPos.lat, startPos.lng]);
    alert('Cannot move plot outside the created cemetery border perimeter.');
    return;
  }
}
```

### 4.3 Connection Restrictions <a name="connection-restrictions"></a>

```typescript
// Border → non-border: BLOCKED
if (sourcePlot.lot_type === 'border' && targetPlot.lot_type !== 'border') {
  alert('Border nodes can only connect to other border nodes.');
  return;
}

// Non-border → border: BLOCKED
if (sourcePlot.lot_type !== 'border' && targetPlot.lot_type === 'border') {
  alert('Other nodes cannot connect to border nodes.');
  return;
}
```

---

## 5. Layer Membership <a name="layer-membership"></a>

Both Block and Border belong to the **Polygon** layer:

```typescript
// TOOL_LAYER_MAP
export const TOOL_LAYER_MAP: Record<PlacementTool, 'polygon' | 'plots' | 'pathing'> = {
  block: 'polygon',
  border: 'polygon',
  standard: 'plots',
  apartment: 'plots',
  ground: 'plots',
  entrance: 'pathing',
  point: 'pathing',
};
```

**Layer control behavior:**

| Action | Effect on Block | Effect on Border |
|--------|----------------|-----------------|
| Hide Polygon layer | Hidden | Hidden |
| Lock Polygon layer | Cannot drag/edit | Cannot drag/edit |
| Toggle Block sub-layer | Hidden/shown | No effect |
| Toggle Border Nodes sub-layer | No effect | Hidden/shown |
| Hide All | Hidden | Hidden |

**LOT_TYPE_LAYER mapping (for lock checks):**

```typescript
const LOT_TYPE_LAYER: Record<string, EditableLayer> = {
  block: 'polygon',
  border: 'polygon',
  // ...
};
```

---

## 6. GeoJSON Export <a name="geojson-export"></a>

Blocks with `polygon_vertices` are exported directly as their polygon shape. Legacy blocks use the width/height rectangle conversion:

```typescript
const plotToFeature = (p: Plot) => {
  // Polygon blocks: export vertices directly
  if (p.lot_type === 'block' && p.polygon_vertices && p.polygon_vertices.length >= 3) {
    const coords = p.polygon_vertices.map(([lat, lng]) => [lng, lat]);
    coords.push(coords[0]); // Close the polygon
    return {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [coords] },
      properties: { id: p.id, plot_number: p.plot_number, ... },
    };
  }
  // Legacy blocks: convert width/height to corners
  const w = p.width || defaultPlotSize(p.lot_type).w;
  const h = p.height || defaultPlotSize(p.lot_type).h;
  const rot = ((p.rotation || 0) * Math.PI) / 180;
  // ... rotation math for corner coordinates ...
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [corners] },
    properties: { id: p.id, plot_number: p.plot_number, ... },
  };
};
```

**Export includes all GIS markers:**

```typescript
cemeteryPlots.forEach((p) => features.push(plotToFeature(p)));
```

---

## 7. Keyboard Shortcuts <a name="keyboard-shortcuts"></a>

| Key | Tool | Action |
|-----|------|--------|
| `6` | Block | Activate block tool + switch to place mode |
| `7` | Border | Activate border tool + switch to place mode |
| `Escape` | Block | Cancel polygon drawing, discard all vertices |

**Block keyboard shortcut:**

```typescript
if (e.key === '6' && isToolEnabled('block') && ws.isToolVisible('block')) {
  ws.setActivePlacementTool('block');
  ws.setPlaceMode();
}
```

**Escape to cancel polygon drawing:**

```typescript
if (e.key === 'Escape' && activeGisTool === 'block' && isDrawingPolygon) {
  setDrawingVertices([]);
  setDrawingMouseLatLng(null);
  return;
}
```

Both shortcuts are gated by feature flags and layer visibility:

- `isToolEnabled('block')` — checks server-side feature flag
- `ws.isToolVisible('block')` — checks `toolVisibility.block && layerVisibility.polygon`

---

## Architecture Diagram

```
┌─────────────────────────────────────────────────────┐
│                   Engineer Workspace                 │
├─────────────────────────────────────────────────────┤
│                                                     │
│  ┌──────────────┐    ┌──────────────┐               │
│  │  Block Tool  │    │ Border Tool  │               │
│  │  (Key: 6)    │    │  (Key: 7)    │               │
│  └──────┬───────┘    └──────┬───────┘               │
│         │                    │                      │
│         ▼                    ▼                      │
│  ┌──────────────┐    ┌──────────────┐               │
│  │   Polygon    │    │ Simple Click │               │
│  │   Drawing    │    │  (2m × 2m)   │               │
│  │ (click verts)│    │              │               │
│  └──────┬───────┘    └──────┬───────┘               │
│         │                    │                      │
│         ▼                    ▼                      │
│  ┌──────────────────────────────────────┐           │
│  │         border_nodes table           │           │
│  │  border_type: 'block_border'         │           │
│  │  polygon_vertices: JSON array        │           │
│  │  border_type: 'cemetery_boundary'    │           │
│  └──────────────────────────────────────┘           │
│         │                    │                      │
│         ▼                    ▼                      │
│  ┌──────────────┐    ┌──────────────┐               │
│  │   Leaflet    │    │ Green Circle │               │
│  │  <Polygon>   │    │ + Polyline   │               │
│  │ + vertex     │    │ (z-order: 0) │               │
│  │   handles    │    └──────┬───────┘               │
│  │ (z-order: 1) │           │                      │
│  └──────┬───────┘           ▼                      │
│         │            ┌──────────────┐               │
│         │            │   Polygon    │               │
│         │            │  (≥3 nodes)  │               │
│         │            └──────┬───────┘               │
│         │                   │                      │
│         ▼                   ▼                      │
│   Centroid-based      Boundary Constraint          │
│   plot adoption    (all assets must stay inside)   │
│   (ray-casting)                                     │
└─────────────────────────────────────────────────────┘
```
