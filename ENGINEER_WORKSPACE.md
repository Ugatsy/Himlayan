# Engineer Workspace — Complete Documentation

> **System:** Himlayan Cemetery Management System
> **Stack:** Laravel 13 (PHP 8.4) + Inertia + React 19 + TypeScript + Leaflet + Tailwind
> **Access:** `/engineer` (Home) and `/engineer/workspace` (GIS Editor)
> **Roles:** `engineer`, `super_admin`

---

## Table of Contents

1. [Overview](#1-overview)
2. [Architecture — Three Independent Systems](#2-architecture--three-independent-systems)
3. [Navigation & Layout](#3-navigation--layout)
4. [Workspace Mode Controls (Select / Pan)](#4-workspace-mode-controls-select--pan)
5. [Layer Visibility System](#5-layer-visibility-system)
6. [Editable Layer System](#6-editable-layer-system)
7. [Property Inspector](#7-property-inspector)
8. [Placement Tools](#8-placement-tools)
9. [Cemetery Management](#9-cemetery-management)
10. [GIS Map Editor](#10-gis-map-editor)
11. [Plot Management](#11-plot-management)
12. [Plot Editor Overlay](#12-plot-editor-overlay)
13. [Connection System](#13-connection-system)
14. [Boundary / Polygon System](#14-boundary--polygon-system)
15. [Block Zones](#15-block-zones)
16. [CAD Import](#16-cad-import)
17. [Deceased Stacking](#17-deceased-stacking)
18. [Undo / Redo System](#18-undo--redo-system)
19. [Save Flow](#19-save-flow)
20. [GeoJSON Export](#20-geojson-export)
21. [Live Collaboration & Sync](#21-live-collaboration--sync)
22. [Right-Click Context Menus](#22-right-click-context-menus)
23. [Keyboard Shortcuts](#23-keyboard-shortcuts)
24. [Layer Persistence (localStorage)](#24-layer-persistence-localstorage)
25. [API Endpoints](#25-api-endpoints)
26. [Feature Flags & Access Control](#26-feature-flags--access-control)
27. [Business Rules & Constraints](#27-business-rules--constraints)
28. [File Reference](#28-file-reference)

---

## 1. Overview

The Engineer Workspace is the core GIS-based cemetery layout editor. It allows authorized engineers and super admins to:

- Create and manage multiple cemetery maps
- Draw cemetery boundaries using perimeter border nodes
- Place individual burial plots (single, family, apartment)
- Place pathfinding waypoints and entrance gates
- Define block zones that group plots into named sections
- Import plot layouts from CAD/DXF files
- Define connections between path nodes for A* pathfinding
- Track deceased occupants per plot (up to 5 stacks for apartment lots)
- Export cemetery data as GeoJSON
- Collaborate in real-time with other editors
- Control layer visibility and editability independently (GIS/CAD-style)

The workspace is a single-page React component rendering a Leaflet map with floating panels, context menus, modals, and overlays.

---

## 2. Architecture — Three Independent Systems

The workspace is built on three completely independent systems. They do not affect each other.

```
┌──────────────────────────────────────────────────────────────┐
│                     WORKSPACE STATE                           │
│                                                               │
│  ┌─────────────────┐  ┌──────────────────┐  ┌──────────────┐ │
│  │  PLACEMENT TOOLS │  │ LAYER VISIBILITY │  │   EDITABLE   │ │
│  │                  │  │                  │  │    LAYER     │ │
│  │  What gets       │  │  What renders    │  │              │ │
│  │  created when    │  │  on the map      │  │  What can    │ │
│  │  you click       │  │                  │  │  be modified │ │
│  │                  │  │  Never affects:  │  │              │ │
│  │  Never affects:  │  │  • editing       │  │  Never       │ │
│  │  • visibility    │  │  • saving        │  │  affects:    │ │
│  │  • editability   │  │  • selection     │  │  • visibility│ │
│  │                  │  │  • DB records    │  │  • saving    │ │
│  │  [1]-[7] keys    │  │                  │  │              │ │
│  └─────────────────┘  └──────────────────┘  └──────────────┘ │
│                                                               │
│  SELECT / PAN are permanent workspace modes, always available │
│  via [A] and [W] shortcuts, independent of placement tools.  │
└──────────────────────────────────────────────────────────────┘
```

### Key Principle

**Visibility is NOT editing.** Hiding a layer does not prevent editing. Locking a layer does not hide it. These are orthogonal concerns.

---

## 3. Navigation & Layout

### Engineer Home Screen (`/engineer`)

The landing page displays all cemeteries as cards in a grid. Each card shows:

- **Cover image or map preview** (toggleable)
- Cemetery name and location
- Plot count badge
- Quick-action buttons: Edit Map (pencil), Delete (trash)

**Search bar** filters cemeteries by name or location.

**Add Cemetery** button opens a creation modal (see Section 9).

### Navbar

Shared between the Home Screen and Workspace. Contains:

| Element | Function |
|---------|----------|
| **Logo** | LGU Solano seal + "Engineer Editing Workspace" label |
| **Undo / Redo buttons** | Circular arrow icons, disabled when stacks are empty |
| **Notification bell** | Polls `/api/user-notifications` every 60s; shows unread count; dropdown with "Mark all read" / "Clear all" |
| **Download menu** | Dropdown listing all cemeteries with individual download buttons (GeoJSON export) |
| **Avatar stack** | Current user + up to 3 other **online** members of this workspace (realtime presence), with a `+N` chip when more are online; opens the collaborator panel |
| **Collaborator panel** | Lists who is online right now, plus the Live / Reconnecting / Realtime unavailable status line |
| **Profile** | Avatar upload, name/email editing, password change, logout |

> **Note:** the cemetery invitation system was removed — there is no invite
> button, invite popover, `/api/invites*` route or `cemetery_collaborators`
> table any more. The header shows realtime presence only.

### Workspace Layout

```
┌──────────────────────────────────────────────────────────────┐
│  Cemetery Tabs          Selection Panel (top-right)          │
│  ┌──────────────┐       ┌──────────────────┐                │
│  │ Cemetery A ● │       │ 3 items selected  │                │
│  │ Cemetery B   │       │ [Delete] [Clear]  │                │
│  │ + Add New    │       └──────────────────┘                │
│  └──────────────┘                                           │
│                                                               │
│  ┌──────┐  ┌──────────┐  ┌──────────┐                       │
│  │ A ◀  │  │ LAYERS   │  │EDITABLE  │                       │
│  │ W    │  │ ☑ Polygon│  │ 🔓Polygon│                       │
│  └──────┘  │ ☑ Plots  │  │ 🔒Plots  │                       │
│            │ ☑ Pathing│  │ 🔒Pathing│                       │
│            │ ─────── │  └──────────┘                       │
│            │ Show/None│  ┌──────────┐                       │
│            │ Reset    │  │PROPERTIES│                       │
│            └──────────┘  │ Lot #A101│                       │
│                          │ Section A│                       │
│                          │ Type: single│                    │
│                          └──────────┘                       │
│              LEAFLET MAP                                     │
│                                                               │
│              ┌─────────────────┐                             │
│              │ Toolbar (bottom)│                             │
│              │ [1][2][3]...[7] │                             │
│              └─────────────────┘                             │
│              ┌─────────────────┐                             │
│              │ Coords Readout  │                             │
│              │ Lat / Lng / Zoom│                             │
│              └─────────────────┘                             │
└──────────────────────────────────────────────────────────────┘
```

---

## 4. Workspace Mode Controls (Select / Pan)

Select and Pan are **permanent workspace controls**, always available regardless of the active placement tool. They appear as floating buttons in the upper-left of the map, below the cemetery tabs.

### Controls

| Button | Shortcut | Color When Active | Purpose |
|--------|----------|-------------------|---------|
| Pointer icon | `A` | Blue (`bg-blue-600`) | Select mode — click plots to select, marquee to multi-select |
| Hand icon | `W` | Amber (`bg-amber-500`) | Pan mode — drag to pan the map |

### Behavior

- Select and Pan are **always available** — you never need to re-enable them from the placement toolbar.
- Switching to a placement tool (1-7) does NOT deactivate Select/Pan mode. The placement tool determines what gets created on click; the mode determines cursor behavior.
- In Select mode, clicking the map deselects all plots. Clicking a plot selects it.
- In Pan mode, clicking and dragging pans the map.
- Both modes are persisted in localStorage.

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `A` | Switch to Select mode |
| `W` | Switch to Pan mode |

These shortcuts work globally (unless focused on an input/textarea).

---

## 5. Layer Visibility System

A floating **Layers panel** on the left side of the map controls what is visible. Visibility **never** affects editing, saving, selection, or database records.

### Main Layer Toggles

| Layer | Toggle | What It Controls |
|-------|--------|------------------|
| **Polygon** | Checkbox | Cemetery boundary polygon, border nodes, polygon fill, polygon outline |
| **Plots** | Checkbox | All burial plots (single, apartment, family, block), labels, numbers |
| **Pathing** | Checkbox | Path nodes, entrance nodes, path connections |
| **Selection Overlay** | Checkbox | Selection highlights and editor overlays |
| **CAD Preview** | Checkbox | Imported CAD shape previews |

### Sub-Layer Toggles

Each main layer has expandable sub-toggles:

**Polygon Details:**
| Sub-Layer | Controls |
|-----------|----------|
| Border Nodes | Green border node markers |
| Polygon Fill | Semi-transparent green fill inside the boundary |
| Polygon Outline | Dashed green outline of the boundary |

**Plot Details:**
| Sub-Layer | Controls |
|-----------|----------|
| Single | Single burial plot markers |
| Apartment | Apartment lot markers |
| Ground | Family/ground lot markers |
| Block | Block zone markers |
| Labels | Plot number labels |
| Numbers | Capacity/status numbers |

**Path Details:**
| Sub-Layer | Controls |
|-----------|----------|
| Nodes | Path and entrance node markers |
| Connections | Teal dashed connection polylines |

### Quick Controls

| Button | Action |
|--------|--------|
| **All** | Show every layer and sub-layer |
| **None** | Hide every layer (currently active one stays visible) |
| **Reset** | Restore all layers to default (all visible) |

### How Visibility Affects Rendering

- **Polygon hidden** → boundary polygon, fill, outline, and border nodes do not render
- **Plots hidden** → all plot markers (single, apartment, family, block) do not render
- **Pathing hidden** → path nodes, entrance nodes, and connection polylines do not render
- **Sub-layers hidden** → only that specific element type is hidden (e.g., hiding "Labels" hides plot number labels but plots remain visible)

### What Does NOT Happen When a Layer Is Hidden

- Nothing is deleted from the database
- Hidden objects are still saved on next save
- Hidden objects are still selectable (if selection overlay is visible)
- Hidden objects still exist in the plots/connections arrays
- Server sync continues normally

---

## 6. Editable Layer System

A floating **Editable panel** on the left side controls which layer type can be modified. Only **one layer is editable at a time**. Selection still works on all layers.

### Editable Layer Options

| Layer | Icon | When Unlocked | When Locked |
|-------|------|---------------|-------------|
| **Polygon** | Hexagon | Add/move/delete border nodes, redraw boundary | Cannot modify border nodes or polygon |
| **Plots** | Box | Move/rotate/resize/duplicate/delete/edit plots | Cannot modify any plot properties |
| **Pathing** | Route | Create/move/delete path nodes, create/split/delete connections | Cannot modify path nodes or connections |

### Rules

1. **Only one layer is editable at a time.** Clicking a different layer in the panel switches the editable layer.
2. **Selection works on all layers.** Even if the polygon layer is locked, you can still click a border node to see its properties. You just can't move or delete it.
3. **Saving is not affected.** Locking a layer does not prevent it from being saved. All layers are always saved.
4. **The editable layer persists** in localStorage across sessions.

### What Each Editable Layer Controls

**Polygon Editable:**
- Can: add border nodes, move border nodes, delete border nodes, redraw boundary, resize polygon
- Cannot: edit plots, edit path nodes

**Plots Editable:**
- Can: move plots, rotate, resize, duplicate, delete, edit plot information
- Cannot: modify polygon, modify path nodes

**Pathing Editable:**
- Can: move path nodes, create path nodes, split connections, delete nodes, create/delete connections
- Cannot: modify polygon, modify plots

---

## 7. Property Inspector

A floating **Properties panel** on the left side shows details of the selected object. Properties are always visible, even when the layer is locked.

### Single Selection

When one plot is selected, shows:

| Field | Source |
|-------|--------|
| Lot # | `plot.plot_number` |
| Name | `plot.name` (if set) |
| Section | `plot.section` |
| Type | `plot.lot_type` |
| Lat | `plot.lat` (5 decimal places) |
| Lng | `plot.lng` (5 decimal places) |
| Width | `plot.width` |
| Height | `plot.height` |
| Rotation | `plot.rotation` (degrees) |
| Status | `plot.status` |
| Capacity | `plot.capacity` |
| Price | `plot.price` (formatted as ₱) |

### Multi-Selection

When 2+ plots are selected, shows:
- Total count of selected items
- List of plot numbers (up to 5)

### No Selection

When nothing is selected, shows: "Select an object to view properties."

---

## 8. Placement Tools

The bottom toolbar contains only creation tools (keys 1-7). Select and Pan are in the floating workspace controls (see Section 4).

| Key | Tool | Lot Type | Section | Capacity | Price | Description |
|-----|------|----------|---------|----------|-------|-------------|
| `1` | Standard | `single` | `A` | 1 | 85,000 | Single burial plot |
| `2` | Apartment | `apartment` | `C` | 8 | 60,000 | Multi-tier burial lot |
| `3` | Ground | `family` | `B` | 4 | 35,000 | Family ground lot |
| `4` | Entrance | `entrance` | `ENT` | 1 | 0 | Entrance gate node |
| `5` | Path | `path` | — | — | — | Draws a connected walkway chain (not a single waypoint) |
| `6` | Block | `block` | Auto-named | 100 | 0 | Block boundary zone (click-to-draw polygon) |
| `7` | Border | `border` | `E` | 1 | 20,000 | Cemetery perimeter node |

### How Placement Works

**Clicking the map** with a placement tool equipped:

1. System checks if the click falls inside the cemetery boundary (point-in-polygon via ray-casting).
2. If outside the boundary (and the tool is not `border`), placement is rejected with an alert.
3. If inside a block zone, the plot's section is auto-assigned to the block name.
4. A temporary plot is created locally with a temp ID (`plot-new-{timestamp}-{random}`).
5. The UI updates immediately (optimistic rendering).
6. A background `POST /api/plots` saves the plot to the server.
7. On success, the temp ID is swapped to the real server ID.
8. On failure, the temp plot is removed from the UI and an error is logged.

**Drag-and-drop** from toolbar to map:
- Same as clicking, except the drop position becomes the plot's lat/lng.
- Blocks can also be created via drag marquee.

### Path Drawing & Snapping

The **Path tool (key `5`)** is a map-editing tool, not a waypoint placer. A "pathway" is
not a database row: it is a **graph** over walkway nodes joined by routing edges, and it is
the same network `PathfindingService` routes over on the public map.

Nodes are **independent objects**. A node can exist on its own, be moved, be joined to any
other node, or be deleted — it does not have to belong to the chain currently being drawn.
An edge stores **no geometry**: it is a pair of node ids and is always drawn between those
nodes' *current* coordinates, so moving a node automatically re-routes every incident edge.

Path mode exposes four sub-modes (a segmented switch in the Path HUD — not a second
toolbar, so the Path tool stays one tool with four gestures):

| Sub-mode | Click | Result |
|----------|-------|--------|
| **Draw** | open map | appends a point to the walkway being drawn (original flow) |
| **Node** | open map | drops a **standalone** node, ready to be connected later |
| **Connect** | node A, then node B | persists a real `path_connections` edge between them |
| **Insert** | an existing line | inserts a node at that point and splits the segment |

#### Draw

1. Activate Path mode — a HUD appears showing the staged point count with **Finish Path**
   and **Cancel**.
2. Click the map to append points. Each point snaps to:
   - an existing walkway node within `PATH_NODE_SNAP_METERS` (2.5 m) — the node is reused,
     so two pathways can meet without creating a duplicate dot;
   - otherwise, an existing walkway segment within `PATH_SEGMENT_SNAP_METERS` (1.5 m) —
     the point is projected exactly onto that segment, and on save the segment is split
     into `A → new → B`.
3. Snap tolerances are **real meters**, not degrees, so they behave identically at every
   zoom level.
4. Points closer than `PATH_MIN_SEGMENT_METERS` (1 m) to the previous point are rejected
   with a message rather than persisted as a zero-length segment.
5. `Enter` (or the HUD button) commits the **whole chain in one transaction** via
   `POST /api/path-nodes/bulk`, so a half-saved pathway can never reach the database.
   If the chain reused an existing node it is committed with `PUT /api/path-nodes/bulk`
   instead, preserving that node's identity and any other pathway feeding into it.
6. `Escape` (or Cancel) abandons the draft. Leaving Path mode or switching cemeteries
   also abandons it.

There is **no cap on how many nodes one pathway may contain**. The only limits are real
ones — coordinate range, minimum segment length, endpoint ownership — so a long or highly
branched walkway is never rejected for being "too big".

#### Node

Click anywhere valid to create a standalone node (`POST /api/path-nodes`). It is refused
outside the cemetery boundary, and refused on top of an existing node (that would create a
duplicate vertex with two coincident positions). Switch to **Connect** to join it to
something.

#### Connect

1. Click the first node. It is selected (so its handle enlarges) and its existing edges are
   highlighted.
2. Click the second node. The edge is persisted via `POST /api/path-connections` as an
   ordinary `path_connections` row, so A* traverses it with no special casing.
3. Rejected — client-side first, then independently on the server:
   - a node connected to itself;
   - a pair that is already joined, **in either direction** (the graph is undirected, so
     `A→B` and `B→A` are the same physical walkway);
   - an endpoint that does not exist or belongs to another cemetery.
4. `Escape` or re-clicking the source cancels.

Right-click any walkway node → **Connect Nodes…** enters this sub-mode with that node
already chosen as the source.

#### Insert

1. Hovering a walkway line shows a ghost marker labelled **Insert Node Here**, placed at
   the **closest point on that segment**, not at the cursor.
2. Clicking it calls `POST /api/path-connections/split`, which re-projects the point onto
   the segment server-side and then, **in one transaction**, creates the vertex, deletes
   the original `A→B` edge and creates `A→C` and `C→B`. The original edge is genuinely
   gone, not hidden underneath the new segments.
3. A split that would produce a segment shorter than 1 m (i.e. clicked on an endpoint) is
   rejected rather than persisted as a zero-length walkway.
4. After insertion the new node is a **free vertex**: dragging it anywhere moves only that
   node, both segments follow it, and neither `A` nor `B` moves.

The hit target is zoom-aware — authored in screen pixels (`PATHWAY_HIT_TOLERANCE_PX`) and
converted to meters at the cursor's latitude — so the line is equally easy to hit at
block-level zoom and at whole-park zoom. A fixed meter tolerance would be sub-pixel when
zoomed out and would swallow the map when zoomed in.

#### Editing a saved network

| Action | Where | Persisted as |
|--------|-------|--------------|
| Move node | drag the node | `PUT /api/path-nodes/{id}` (edges follow; stored edge weights recomputed) |
| Delete node | right-click → **Delete Node** | `DELETE /api/path-nodes/{id}?cemetery_id=…` — removes the node and **every** attached edge, in one transaction |
| Delete node & bridge | right-click → **Delete Node & Connect Neighbours** (only when the node has exactly 2 neighbours) | as above, plus one new `A–C` edge |
| Delete segment | click the line, then **Delete Segment** | `DELETE /api/path-connections` |

An edge row id is **not** the identity of a walkway — the endpoint pair is. `sync`
preserves the row (and therefore the id) of any pair that has not changed, so ids stay
stable across editor saves and across collaborators. Both `split` and `disconnect` also
accept the endpoint pair, and the editor sends both locators, so an edit never fails just
because the network was rewritten since it was last read.

| Select Pathway | right-click → **Select Pathway** | highlights the whole connected chain |
| Delete Pathway | right-click → **Delete Pathway** | `DELETE /api/path-nodes/bulk` — the chain's nodes, routing edges and adjacency rows together |

**Deleting a node never silently reconnects its neighbours.** Removing `B` from
`A — B — C` leaves `A` and `C` as isolated nodes; bridging them is the separate, explicit
"Delete Node & Connect Neighbours" action.

`cemetery_id` is **required** to delete a node, so a bare node id can never remove a row
from a park the caller did not name.

The Path tool is intentionally **not drag-and-droppable**: a drop would strand an
isolated node with no routing edges, which A* can never traverse.

### Border Auto-Connection

When a border node is placed:

1. All border nodes for the active cemetery are sorted by sequential placement number.
2. Connections are automatically generated between consecutive nodes, forming a closed loop.
3. The `polygonCoords` state is updated from the sorted border node positions.

---

## 9. Cemetery Management

### Creating a Cemetery

1. Click **"Add new cemetery map"** on the Home Screen or Workspace tab panel.
2. Fill in:
   - **Cemetery name** (required)
   - **Cover image** (optional upload)
   - **Location/address** (Nominatim autocomplete search)
   - **Interactive mini-map** with draggable pin (lockable toggle)
   - **CAD layout import** (optional — pre-import plot shapes)
3. Click **"Create & Open GIS"**.
4. Server call: `POST /api/cemetery-map` with:
   ```json
   {
     "name": "Himlayan Memorial Park",
     "description": "",
     "image": "...",
     "boundary_data": { "type": "FeatureCollection", "features": [] },
     "cemetery_id": "cemetery-1693000000000",
     "lat": 16.52559,
     "lng": 121.18897,
     "location": "Solano, Nueva Vizcaya",
     "zoom": 16
   }
   ```
5. If CAD shapes were imported, each is saved as a plot via `POST /api/plots`.
6. The workspace opens with the new cemetery active.

### Switching Cemeteries

Click any cemetery tab in the top-left panel. The system:
- Fetches plots filtered by `cemetery_id`
- Fetches connections for that cemetery
- Loads the boundary polygon
- Flies the map to the cemetery center

### Editing a Cemetery

1. Click the **pencil icon** on a cemetery tab.
2. Confirmation modal requires typing **"UPDATE"**.
3. Edit name, location, or cover image.
4. Changes persist on next save.

### Deleting a Cemetery

1. Click the **trash icon** on a cemetery tab.
2. Confirmation modal requires typing **"DELETE"**.
3. Server cascade-deletes: all plots, connections, and the cemetery map record.
4. Workspace switches to the next available cemetery.

---

## 10. GIS Map Editor

### Map Tile Layers

Three tile providers are available:

| Key | Name | URL |
|-----|------|-----|
| `osm` | OpenStreetMap Standard | `tile.openstreetmap.org` |
| `satellite` | Esri World Imagery | `server.arcgisonline.com/World_Imagery` |
| `topo` | OpenTopoMap | `tile.opentopomap.org` |

### Map View Constraints

- **Min zoom:** 19 (locked — cannot zoom out further)
- **Max bounds:** Computed from border plots or polygon coordinates, padded by 10%. If neither exists, uses a fixed 0.005-degree box around the cemetery center.
- **Dragging:** Disabled when at minimum zoom
- **Max bounds viscosity:** 0.8 (rubber-band effect at edges)

### Map Coordinates Readout

A floating black box at bottom-right displays:

| Field | Format |
|-------|--------|
| **Lat** | 5 decimal places |
| **Lng** | 5 decimal places |
| **Zoom** | Current zoom level |

Shows cursor position on hover, map center otherwise.

### Plot Visual Rendering

Each lot type has a distinct visual:

| Lot Type | Shape | Color Logic |
|----------|-------|-------------|
| `single` | Filled rectangle, 2px white border, box-shadow | Status-based: green (available), amber (reserved), red (occupied) |
| `apartment` | Filled rectangle with capacity number inside | Status-based |
| `family` | Filled rectangle with rotated diamond icon | Status-based |
| `block` | Large dashed-border rectangle with label (e.g., "A-1") | Custom color from palette (8 colors) |
| `border` | Green circle (#10b981) with glow | Fixed green |
| `path` | Teal circle (#14b8a6) with glow | Fixed teal |
| `entrance` | Teal circle with amber border + door SVG icon | Fixed teal/amber |

### Zoom-Responsive Sizing

Plots scale differently by type:

| Type | Scale Factor | Notes |
|------|-------------|-------|
| Block | `2^(zoom - 16)` | Tracks geographic scale; maintains footprint when zooming |
| Other plots | `1.22^(zoom - 16)` with clamp | Small enough to read, never oversized |

Walkway geometry is sized from its **real-world** extent via the Web Mercator ground
resolution (`lib/pathNetwork.ts`), never from a fixed pixel size — a fixed size is what
made a saved node look correct while editing and turn into an oversized screen disc after
a save. Stroke width is derived the same way, from the walkway's own width.

| Zoom | m/px | Path node Ø | Entrance Ø | Handle Ø | Line stroke | Situation |
|------|------|-------------|------------|-----------|-------------|-----------|
| 14 | 9.16 | 6 px | 10 px | 16 px | 1.8 px | whole-park view |
| 16 | 2.29 | 6 px | 10 px | 16 px | 1.8 px | cemetery view (default) |
| 18 | 0.57 | 6 px | 10 px | 16 px | 2.8 px | block-level |
| 19 | 0.29 | 6.3 px | 16.8 px | 15.4 px | 4.2 px | working zoom for drawing |
| 20 | 0.14 | 12.6 px | 18 px | 28 px | 4.2 px | plot-level |
| 21 | 0.07 | 24 px | 18 px | 28 px | 4.2 px | maximum zoom |

- **Saved node** — 0.9 m ground radius (clamped to 3–12 px radius).
- **Active editing handle** — 2.2 m ground radius (clamped to 8–14 px radius), drawn only
  while a node is selected or being dragged, so it is easy to grab without dominating the
  map. Normal reads as a small dot, selected as a ringed handle.
- **Walkway line** — 1.6 m ground width (clamped to 1.8–4.2 px), so a path is never a
  thick screen-width band. Selection and the pending-connection highlight add 1.4 px.
- **Line hit area** — an invisible 14 px polyline per segment, so a 2 px line stays easy
  to click. It only accepts clicks in Select mode and in the Path tool's Insert sub-mode,
  so it can never swallow a plot placement or a point being drawn.

---

## 11. Plot Management

### Adding Plots

- **Toolbar click/drop** (see Section 8)
- **CAD import** (see Section 16)

### Editing Plots

#### Resize
- Drag any of the 8 resize handles on the PlotEditorOverlay (see Section 12).
- Width/height update in real-time with rotation-compensated anchor math.
- On mouse-up, persists via `PUT /api/plots/{id}`.

#### Rotate
- Drag the rotate handle below the plot.
- Uses `atan2` for angular delta calculation.
- On mouse-up, persists to server.

#### Drag-Move
- Drag the plot marker.
- Updates lat/lng in real-time.
- **Boundary clamp**: If dragged outside the cemetery boundary, the marker snaps back.
- **Block containment**: If dragged into/out of a block, the section auto-updates.
- On mouse-up, persists via `PUT /api/plots/{id}`.

#### Field Editing
- Right-click context menu → "Edit Details".
- Opens the Plot Details Edit Modal with fields: plot number, section, gate name (entrance), price, notes, coordinates.
- Changes persist via `PUT /api/plots/{id}`.

### Deleting Plots

| Scenario | Behavior |
|----------|----------|
| Single plot | Immediate deletion — no confirmation modal |
| Multiple plots | Confirmation modal requiring typing **"DELETE"** |
| Server call | `DELETE /api/plots/{id}` for each plot (skips temp IDs) |

**Side effects on deletion:**
- Border node deleted → polygon and connections recomputed
- Block deleted → connections cleaned up

### Duplicating Plots

**Single duplicate:**
1. A copy is placed to the right of the original (offset: `w + 10px` in screen space).
2. Boundary check: if the copy falls outside the cemetery boundary, it is rejected.
3. Border duplicates become `path` type.
4. Server: `POST /api/plots` with duplicated properties.

**Multi-duplicate:**
1. All selected plots are duplicated.
2. Connections between duplicated plots are also duplicated (with new IDs).
3. Duplicated border nodes are automatically connected into an independent perimeter loop.

---

## 12. Plot Editor Overlay

When a single plot is selected, an inline editor appears around it with:

### Resize Handles (8 total)

| Handle | Position | Behavior |
|--------|----------|----------|
| NW, NE, SW, SE | Corner | Resize width and height simultaneously |
| N, S, W, E | Midpoint | Resize one dimension only |

- The opposite edge is anchored (center shifts).
- Width/height capped at defaults per lot type (e.g., single: 14x18, block: 60x40).

### Rotate Handle

- A circle below the plot.
- Free rotation via mouse drag.
- Uses `atan2` for angular calculation.

### Delete Handle

- Red circle at the top.
- Calls `removePlot()` immediately.

### Nodes (path/border/entrance)

- Only the rotate handle is shown (no resize handles).

---

## 13. Connection System

### Connection State

```typescript
interface Connection {
  id: string;
  fromId: string;     // plot ID
  toId: string;       // plot ID
  cemetery_id?: string;
}
```

Connections are displayed as **teal dashed polylines** on the map (when the Pathing layer is visible).

### Creating Connections

1. **Manual connect mode:**
   - Right-click a path/border node → "Drag Connect"
   - A banner appears at the top of the map
   - Click another plot to complete the connection
   - Connection is created immediately

2. **Auto-connect for border nodes:**
   - When border nodes are placed or rearranged
   - Connections between consecutive border nodes (sorted by placement order) are automatically generated as a closed loop

3. **Path node snapping:**
   - When placing a path/entrance node near an existing path segment
   - The old connection is split into two new connections through the new node

### Connection Rules

- Border nodes can ONLY connect to other border nodes
- Non-border nodes cannot connect to border nodes
- Duplicate connections (same from/to pair) are prevented
- Self-connections (fromId === toId) are prevented server-side

### Deleting Connections

- **Disconnect all for a node:** Right-click → "Disconnect" → removes all connections involving that node
- **Bulk disconnect:** When deleting a plot, all connections involving that plot are removed

### Syncing Connections

- `POST /api/plot-connections/sync` during save
- **Replace-all sync:** Server deletes all existing connections for the `cemetery_id` and recreates from the provided array
- Temp IDs (plots not yet saved) are excluded from the sync
- The save flow waits for in-flight plot saves to complete before syncing connections

---

## 14. Boundary / Polygon System

### Border Node Placement

The cemetery boundary is defined by placing `border`-type plot nodes in sequence:

1. Equip the **Border** tool (key `7`).
2. Click on the map to place each node.
3. When 3+ border nodes exist, they form a closed polygon (the perimeter).
4. Border nodes are sorted by their sequential placement number (e.g., `E-1`, `E-2`, `E-3`).

### Visual Rendering

| Border Nodes | Rendered As |
|-------------|-------------|
| 3+ connected nodes | Green filled polygon (25% opacity) + dashed outline |
| 2 connected nodes | Dashed polyline |
| 0 nodes but polygonCoords exist | Legacy polygon (green filled + dashed) |

Border node clusters are identified via BFS on the connection graph. Each cluster of 3+ nodes renders its own polygon.

**Note:** Rendering respects the Polygon layer visibility toggle and its sub-toggles (Border Nodes, Polygon Fill, Polygon Outline).

### Boundary Constraints

1. **Point-in-polygon check** (ray-casting algorithm):
   - Non-border plots cannot be placed outside the boundary
   - Enforced on: placement, drag-move, and duplication

2. **Drag boundary clamp:**
   - Markers being dragged are checked against the boundary in real-time
   - If outside, the marker snaps back to the last good position

3. **Border node drag:**
   - Moving a border node recomputes the proposed boundary
   - If moving would eject any existing non-border plot outside the new boundary, the move is rejected

### Polygon State

- `polygonCoords`: Array of `[lat, lng]` pairs representing the boundary
- `geojsonText`: GeoJSON string for display/editing and server persistence
- Kept in sync: when border nodes change, `polygonCoords` is recomputed from sorted border positions

---

## 15. Block Zones

### What is a Block?

A block is a named zone that groups plots into a section. It acts as a container:

- Visual: Large dashed-border rectangle with the block name as label
- Plots placed inside a block's bounding box automatically adopt the block's name as their section
- Block names follow a letter-number scheme (A-1 through Z-9, cycling)

### Creating a Block

1. Equip the **Block** tool (key `4`).
2. **Click** the map: does NOT place a block (blocks are drag-to-create only).
3. **Drag** a marquee rectangle on the map.
4. The marquee dimensions define the block's width, height, and position.
5. A block plot is created with the next available name (e.g., "A-1", "B-2").

### Block Properties

| Property | Value |
|----------|-------|
| lot_type | `block` |
| section | Same as plot_number |
| capacity | 100 |
| color | Assigned from 8-color palette (Yellow, Blue, Green, Purple, Orange, Pink, Cyan, Red) |

### Block Containment

When placing a non-block plot:
1. System checks if the click falls inside any existing block box (via `isPointInBlockBox`).
2. If inside, the plot's section is set to the block name.
3. The plot number becomes `{blockName}-{n}` (e.g., "A-1-1", "A-1-2").

### Renaming a Block

1. Right-click the block → context menu.
2. Edit the block name input.
3. All plots inside the block (checked via `isPointInBlockBox`) have their section and plot_number updated automatically.

### Block Rendering

Blocks use a geographic scale factor (`2^(zoom - 16)`) so they maintain their footprint when zooming, unlike smaller plots which use a gentler `1.22^(zoom - 16)`.

---

## 16. CAD Import

### Supported Formats

- `.dxf` (ASCII DXF format)
- `.cad`
- `.txt`

### How It Works

1. **Parse:** The `parseDxf()` function reads the file as text and extracts:
   - LWPOLYLINE (with closed flag)
   - POLYLINE (with VERTEX entities)
   - LINE entities
   - Computes `CadBounds` (min/max x/y across all shapes)
   - Converts closed shapes to oriented bounding rectangles (`CadBox`)

2. **Filter:** Degenerate shapes are skipped:
   - Area < 1 square unit
   - Open lines/polylines
   - Shapes with fewer than 3 vertices

3. **Project:** `projectCadLayout()` converts CAD boxes to map coordinates:
   - 1 CAD unit = 1 meter (configurable)
   - Layout centered on anchor point (map center or cemetery pin)
   - Width/height converted to plot units using `plotUnitsPerMeter = 1 / 0.0000035 / 111320`

4. **Preview:** Projected shapes render as green polygons on the map (`CadPreviewBoxes`). Respects the CAD Preview layer visibility toggle.

5. **Save:** On confirm, each projected shape is created as a `single` plot:
   ```
   POST /api/plots
   {
     section: 'IMPORT',
     lot_type: 'single',
     notes: 'Imported from CAD layout ({fileName})'
   }
   ```

### CAD Import Locations

- **Workspace toolbar** — "Import CAD Layout" button in top-right floating controls
- **Add Cemetery modal** — CAD import available inside the mini-map for pre-importing layouts with a new cemetery

---

## 17. Deceased Stacking

### Business Rule

**MAX_STACKS = 5** — Apartment lots can have at most 5 deceased name stacks.

### How It Works

1. Right-click an occupied or reserved plot.
2. The context menu shows a **Deceased Names** editor.
3. For **apartment lots:** Shows numbered stack levels (#1 through #N) with text inputs.
   - "Add Stack" button (disabled at MAX_STACKS)
   - "Remove Level" (X) button per stack
4. For **other lot types:** Shows a single deceased name input.

### Data Persistence

Each name change triggers `applyDeceasedNamesUpdate()`:
1. Truncates to MAX_STACKS
2. Counts filled names
3. Builds payload: `{ deceased_names, capacity, current_occupants, notes: JSON.stringify({deceased_names, user_notes}) }`
4. Updates local state immediately
5. Persists via `PUT /api/plots/{id}`

The `deceased_names` field is stored as a JSON array. The `notes` field also contains a JSON structure with `deceased_names` and `user_notes` as separate keys (for backward compatibility).

---

## 18. Undo / Redo System

### Stacks

- `undoStack`: Up to 50 snapshots of the entire `plots` array (deep-copied)
- `redoStack`: Cleared on every new action

### How It Works

**Saving to undo stack** (`saveToUndoStack()`):
- Called before any destructive action: add, delete, move, resize, rotate, rename
- Pushes current `plots` to undo stack
- Clears redo stack

**Undo** (`Ctrl+Z` / `Cmd+Z`):
1. Pops the last snapshot from undoStack
2. Pushes current plots to redoStack
3. Restores the `plots` state
4. Reconciles selection state
5. **Server sync:** Computes diff between current and previous states:
   - Plots in current but not in previous → `DELETE /api/plots/{id}` (skips temp IDs)
   - Plots in previous but not in current → `POST /api/plots` (restores deleted plots)
   - Plots with changed properties → `PUT /api/plots/{id}` (restores old values)

**Redo** (`Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y`):
- Same logic in reverse direction

---

## 19. Save Flow

### `handleSaveAllAssets` (the main save button)

1. **Wait for pending plot saves** (up to 8 seconds, polling every 200ms).
   - Background POSTs for each plot are tracked via `pendingTempIdsRef`.
   - If plots are still pending after timeout, a warning is logged but save proceeds.

2. **Save boundary** via `handleSaveBoundary()`:
   - If 3+ polygon coords exist, builds a GeoJSON FeatureCollection with a Polygon geometry.
   - `POST /api/cemetery-map` with name, boundary_data, cemetery_id, lat, lng, location, zoom.
   - Server upserts by `cemetery_id`.

3. **Sync connections:**
   - Filters connections to the active cemetery.
   - Resolves temp IDs via `tempIdSwapRef`.
   - `POST /api/plot-connections/sync` with the complete connection list.
   - Server replaces all connections for the cemetery.

4. **Update local state** and dispatch `himlayan_plots_updated` CustomEvent for cross-tab sync.

5. **Show success toast** for 4 seconds (only if no errors occurred).

### Individual Plot Saves

Each plot is saved independently on placement via a background `POST /api/plots`. The save button does NOT re-save individual plots — it only handles the boundary and connections.

---

## 20. GeoJSON Export

`handleDownloadCemetery()` builds a GeoJSON FeatureCollection:

| Feature Type | Geometry | Properties |
|-------------|----------|------------|
| Cemetery boundary | Polygon | `role: "cemetery_boundary"` |
| Each plot | Rotated rectangle Polygon | id, plot_number, section, lot_type, status, capacity, price, width, height, rotation, color, deceased_names, etc. |
| Each connection | LineString | `role: "plot_connection"` |

Downloads as `{cemetery-name}-status.geojson`.

Available from the **Download** button in the Navbar.

---

## 21. Live Collaboration & Sync

### Polling

Every 8 seconds, the workspace fetches:
- `GET /api/plots?limit=10000` (all plots)
- `GET /api/plot-connections` (all connections)

**Skipped during drag:** If `isDraggingRef` or `editorDragRef` is true, sync is paused to avoid overwriting local geometry changes mid-drag.

### Merge Strategy

- Server data is merged with local data.
- Local geometry (width, height, lat, lng, rotation) is preserved for existing plots.
- New remote plots are added.
- Optimistic plots (pending temp IDs) are preserved during merge.

### Cross-Tab Sync

- `himlayan_plots_updated` CustomEvent dispatched on save
- `localStorage.setItem('himlayan_plots_updated_at', ...)` written
- Other tabs listen for this event and re-fetch data

### Collaborator Presence

- Presence is read from the realtime channel (`connectionStatus === 'connected'` and a
  subscribed channel); there is **no polling heartbeat** — `POST /api/invites/presence`
  and `GET /api/invites` were removed with the cemetery invitation system
- The server-side workspace session system is gone too: no `workspace_sessions`
  table, no `POST /api/workspace-sessions/*` join/keepalive/leave endpoints, no
  `WorkspaceSession*` broadcast events, no `EnsureWorkspaceAccess` middleware, no
  `workspace-sessions` rate limiter and no every-minute cleanup command.
  **Presence needs no database table, no cron and no queue** — Laravel's only
  realtime job is signing `POST /broadcasting/auth`.
- Roster rule: `here()` seeds it, `joining` adds, `leaving` removes (and takes
  that member's cursors); a `here()` reseed also drops cursors of anyone absent
- Online co-editors shown in the navbar avatar stack (self + up to 3 others, `+N` beyond)
- The collaborator panel lists online members only; with no provider mounted
  (the Engineer home screen) the header shows only the current user

---

## 22. Right-Click Context Menus

### Block Context Menu

| Element | Function |
|---------|----------|
| Block name input | Rename block (renames all contained plots) |
| Color picker | 8-color palette for block accent color |
| Plot count | Display only |
| Duplicate button | Duplicate the block |
| Delete button | Delete the block |

### Node Context Menu (path/border/entrance)

| Element | Function |
|---------|----------|
| Node type + number | Display only |
| Gate name input | Entrance nodes only |
| "Drag Connect" | Enter connection mode |
| "Disconnect" | Remove all connections for this node |
| "Delete Node" | Delete the node |
| "Select Pathway" | Walkway nodes only — highlight the whole connected chain |
| "Delete Pathway" | Walkway nodes only — remove the chain's nodes, edges and adjacency rows |
| "Connect Nodes…" | Walkway nodes only — enter the Path tool's Connect sub-mode with this node as the source |
| "Delete Node" | Walkway nodes only — remove this node and every edge attached to it, without reconnecting its neighbours |
| "Delete Node & Connect Neighbours" | Walkway nodes with exactly 2 neighbours only — remove the node and bridge them |

### Regular Plot Context Menu (single/family/apartment)

| Element | Function |
|---------|----------|
| Status display | Shows reserved burial info if applicable |
| Deceased names editor | Stack editor for non-available plots |
| Section, lot type, capacity, price | Display only |
| Quick status toggle | Available / Reserved / Occupied |
| Quick lot type toggle | Single / Family |
| Duplicate button | Duplicate the plot |
| "Edit Details" | Open full plot details modal |
| Delete button | Delete the plot |

---

## 23. Keyboard Shortcuts

### Placement Tools (Bottom Toolbar)

| Key | Action |
|-----|--------|
| `1` | Equip Standard (single plot) tool |
| `2` | Equip Apartment tool |
| `3` | Equip Ground (family) tool |
| `4` | Equip Block tool |
| `5` | Equip Entrance tool |
| `6` | Equip Point (path) tool |
| `7` | Equip Border tool |

### Workspace Mode Controls (Always Available)

| Key | Action |
|-----|--------|
| `A` | Switch to Select mode |
| `W` | Switch to Pan mode |

### General

| Key | Action |
|-----|--------|
| `Ctrl+Z` / `Cmd+Z` | Undo |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Redo |
| `Ctrl+Y` / `Cmd+Y` | Redo |
| `Delete` / `Backspace` | Delete selected plot(s) |
| `Shift` | Multi-select modifier (enables marquee select mode) |

---

## 24. Layer Persistence (localStorage)

All workspace preferences are persisted in `localStorage` under the key `himlayan_workspace_prefs`.

### Stored Preferences

| Key | Type | Default |
|-----|------|---------|
| `mode` | `'select' \| 'pan'` | `'select'` |
| `editableLayer` | `'polygon' \| 'plots' \| 'pathing'` | `'plots'` |
| `layerVisibility.polygon` | `boolean` | `true` |
| `layerVisibility.plots` | `boolean` | `true` |
| `layerVisibility.pathing` | `boolean` | `true` |
| `layerVisibility.selectionOverlay` | `boolean` | `true` |
| `layerVisibility.cadPreview` | `boolean` | `true` |
| `layerVisibility.polygonSub.borderNodes` | `boolean` | `true` |
| `layerVisibility.polygonSub.polygonFill` | `boolean` | `true` |
| `layerVisibility.polygonSub.polygonOutline` | `boolean` | `true` |
| `layerVisibility.plotSub.single` | `boolean` | `true` |
| `layerVisibility.plotSub.apartment` | `boolean` | `true` |
| `layerVisibility.plotSub.ground` | `boolean` | `true` |
| `layerVisibility.plotSub.block` | `boolean` | `true` |
| `layerVisibility.plotSub.labels` | `boolean` | `true` |
| `layerVisibility.plotSub.numbers` | `boolean` | `true` |
| `layerVisibility.pathSub.nodes` | `boolean` | `true` |
| `layerVisibility.pathSub.connections` | `boolean` | `true` |
| `activePlacementTool` | `PlacementTool` | `'standard'` |

### Behavior

- Preferences are saved on every state change.
- On reload, preferences are restored automatically.
- If localStorage is unavailable or corrupted, defaults are used.
- The quick controls (Show All / None / Reset) override the full visibility state at once.

---

## 25. API Endpoints

### PlotController (`/api/plots`)

| Method | Route | Auth | Middleware | Purpose |
|--------|-------|------|-----------|---------|
| `GET` | `/api/plots` | No | None | List plots with filters (section, lot_type, status, price, search). Paginated. |
| `GET` | `/api/plots/next-available` | No | None | Suggest next available lot. |
| `GET` | `/api/plots/{id}` | No | None | Get single plot by ID or plot_number. |
| `POST` | `/api/plots` | Yes | `feature_for_role:map_editor` | Create a plot. |
| `PUT` | `/api/plots/{id}` | Yes | `feature_for_role:map_editor` | Update a plot. |
| `DELETE` | `/api/plots/{id}` | Yes | `feature_for_role:map_editor` | Delete a plot. |

**Create payload:**
```json
{
  "plot_number": "A-101",
  "section": "A",
  "lot_type": "single",
  "capacity": 1,
  "price": 85000,
  "status": "available",
  "lat": 16.525,
  "lng": 121.189,
  "width": 14,
  "height": 18,
  "rotation": 0,
  "cemetery_id": "cemetery-1693000000000",
  "notes": "Created via GIS single tool."
}
```

**Updatable fields:** plot_number, name, section, lat, lng, lot_type, capacity, current_occupants, status, price, nearest_path_node_id, notes, width, height, rotation, color, cemetery_id, deceased_names (max 5), burial_date, burial_time, inquirer_name, deceased_name.

### CemeteryMapController (`/api/cemetery-map`)

| Method | Route | Auth | Middleware | Purpose |
|--------|-------|------|-----------|---------|
| `GET` | `/api/cemetery-map` | No | `feature:map` | List all cemetery maps (cached 1 hour). |
| `POST` | `/api/cemetery-map` | Yes | `feature_for_role:map_editor` | Create or update a cemetery map. Upserts by `cemetery_id`. |
| `DELETE` | `/api/cemetery-map` | Yes | `feature_for_role:map_editor` | Delete cemetery maps by cemetery_id. Also deletes PlotConnections. |

### PlotConnectionController (`/api/plot-connections`)

| Method | Route | Auth | Middleware | Purpose |
|--------|-------|------|-----------|---------|
| `GET` | `/api/plot-connections` | No | `feature:map` | List connections, optionally filtered by cemetery_id. |
| `POST` | `/api/plot-connections/sync` | Yes | `feature_for_role:map_editor` | Replace-all sync of connections for a cemetery. |

---

## 26. Feature Flags & Access Control

### Route Middleware

| Route | Middleware |
|-------|-----------|
| `GET /engineer` | `auth`, `verified`, `role:engineer,super_admin` |
| `GET /engineer/workspace` | `auth`, `verified`, `role:engineer,super_admin` |
| `POST /api/plots` | `auth`, `feature_for_role:map_editor` |
| `PUT /api/plots/{id}` | `auth`, `feature_for_role:map_editor` |
| `DELETE /api/plots/{id}` | `auth`, `feature_for_role:map_editor` |
| `POST /api/plot-connections/sync` | `auth`, `feature_for_role:map_editor` |
| `POST /api/cemetery-map` | `auth`, `feature_for_role:map_editor` |
| `DELETE /api/cemetery-map` | `auth`, `feature_for_role:map_editor` |

### Tool-Level Feature Flags

Each engineer tool can be individually toggled in the `settings` table:

| Setting Key | Controls |
|-------------|----------|
| `engineer_tools.standard.enabled` | Single plot tool |
| `engineer_tools.apartment.enabled` | Apartment tool |
| `engineer_tools.ground.enabled` | Family/ground tool |
| `engineer_tools.block.enabled` | Block zone tool |
| `engineer_tools.entrance.enabled` | Entrance gate tool |
| `engineer_tools.point.enabled` | Pathfinding waypoint tool |
| `engineer_tools.border.enabled` | Border node tool |

If a tool is disabled, its toolbar button is hidden and its keyboard shortcut is ignored.

### RBAC

- **Engineer** (`role:engineer`): Full access to workspace, subject to tool feature flags
- **Super Admin** (`role:super_admin`): Full access, bypasses feature flags

---

## 27. Business Rules & Constraints

| Rule | Details |
|------|---------|
| **Point-in-polygon enforcement** | Non-border plots cannot be placed outside the cemetery boundary. Enforced on placement, drag-move, and duplication. |
| **Border node isolation** | Border nodes can only connect to other border nodes. Non-border nodes cannot connect to border nodes. |
| **MAX_STACKS = 5** | Apartment lots can have at most 5 deceased name stacks. |
| **Block naming** | Blocks use a letter-number scheme (A-1 through Z-9, cycling). Plots inside a block adopt the block's name as their section. |
| **Block rendering scale** | Blocks track geographic scale (`2^zoom`) while smaller plots use `1.22^zoom`. |
| **Optimistic UI** | New plots get temp IDs for instant visual feedback. Server saves happen in the background. Failed saves remove the plot from UI. |
| **Undo/redo with server sync** | Undo/redo operations sync with the server, not just local state. |
| **Replace-all connection sync** | The sync endpoint replaces all connections for a cemetery. The client must always send the complete list. |
| **Live collaboration polling** | Plots and connections re-fetch every 8 seconds (paused during drag). |
| **Feature flags** | Each tool can be individually toggled in the settings table. |
| **Ordinance fee override** | If ordinance API returns a fee, the price field is disabled. |
| **CAD import** | Only processes closed shapes. Lines and open polylines are skipped. |
| **Cemetery deletion cascade** | Deleting a cemetery deletes all its plots and connections. |
| **Deletion confirmation** | Single plot = immediate. Multi-plot = type "DELETE". Cemetery delete = type "DELETE". Cemetery edit = type "UPDATE". |
| **Three independent systems** | Placement tools, layer visibility, and editability are completely independent. Changing one never affects the others. |
| **Selection always works** | Objects are selectable regardless of which layer is editable or visible (as long as selection overlay is visible). |

---

## 28. File Reference

| File | Path | Purpose |
|------|------|---------|
| EngineerWorkspacePage | `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` | Main workspace |
| EngineerHomeScreen | `resources/js/Pages/Engineer/EngineerHomeScreen.tsx` | Cemetery card grid landing page |
| Navbar | `resources/js/Components/Engineer/Navbar.tsx` | Shared navigation bar |
| CadLayoutImportButton | `resources/js/Components/Engineer/CadLayoutImportButton.tsx` | CAD file upload component |
| useWorkspaceState | `resources/js/hooks/useWorkspaceState.ts` | Centralized workspace state hook with localStorage persistence |
| Workspace Types | `resources/js/types/workspace.ts` | TypeScript types for workspace state |
| parseCadLayout | `resources/js/lib/parseCadLayout.ts` | DXF parser library |
| PlotController | `app/Http/Controllers/Api/PlotController.php` | Plot CRUD API |
| CemeteryMapController | `app/Http/Controllers/Api/CemeteryMapController.php` | Cemetery map CRUD API |
| PlotConnectionController | `app/Http/Controllers/Api/PlotConnectionController.php` | Connection sync API |
| Routes | `routes/web.php` | All routes with middleware |
| Geo Constants | `resources/js/constants/geo.ts` | Shared geometry constants |
| TypeScript Types | `resources/js/types/index.ts` | Plot, Connection, and other type definitions |
| Plot Model | `app/Models/Plot.php` | Eloquent model with fillable, casts, relationships |
| Plot Migration | `database/migrations/2026_08_01_000005_create_plots_table.php` | Plots schema |
| FeatureService | `app/Services/FeatureService.php` | Feature flag registry |
| EnsureFeatureForRole | `app/Http/Middleware/EnsureFeatureForRole.php` | Feature + role middleware |
