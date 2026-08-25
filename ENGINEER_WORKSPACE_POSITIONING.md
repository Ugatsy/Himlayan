# Engineer Workspace — Floating Component Positioning

All floating UI elements in `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` use CSS `position: absolute` relative to the map container (except modals which use `position: fixed`). This document catalogues every floating component, its position, z-index, and layout rules.

---

## Coordinate Zones

```
 ┌──────────────────────────────────────────────────────────┐
 │  TOP-LEFT              TOP-CENTER           TOP-RIGHT    │
 │  (z-30)                (z-40)               (z-30)       │
 │  Left Sidebar          Banners              Save Controls│
 │                                                           │
 │                                                           │
 │                                                           │
 │                                                           │
 │                                                           │
 │                                                           │
 │  BOTTOM-LEFT          BOTTOM-CENTER         BOTTOM-RIGHT │
 │  (z-30)                (z-30)               (z-30)       │
 │  Legend                Toolbar               Select/Pan   │
 │                            ↑                  (z-30)      │
 │                      [Instruction]           Cursor (z-1k)│
 └──────────────────────────────────────────────────────────┘
```

---

## 1. Left Sidebar

**Wrapper:**
```
className="absolute top-4 left-4 sm:left-8 z-30 flex flex-col gap-2 max-w-xs w-full overflow-y-auto max-h-[calc(100vh-2rem)]"
```
All child panels live inside a single absolutely-positioned flex column with `gap-2` spacing. The sidebar scrolls vertically if total height exceeds `100vh - 2rem`, preventing clipping on small viewports (e.g. 768px laptop).

| # | Panel | Width | Inner Constraints |
|---|-------|-------|-------------------|
| 1a | Cemetery Tabs (dark card) | `max-w-xs w-full` (~20rem) | `max-h-60 overflow-y-auto` on the tab list |
| 1b | Layer Management Panel | `w-full` (fills sidebar) | none — 3-row flat layout, no sub-layer expansion |

**Key design decisions:**
- **Layer Management Panel** is the single source of truth for: component visibility (eye), tool visibility (wrench), and lock state (lock). Three separate panels (LayerVisibility, EditableLayer, PropertyInspector) were consolidated.
- **3 rows, no sub-layer breakdown:** Plots / Polygon / Pathing. Each row has 3 icon-sized controls: 👁 vis, 🔧 tool, 🔓 lock.
- **Select/Pan excluded** from tool visibility — always rendered in toolbar, never gated.
- **Lock state is independent per layer.** `layerLockState: Record<EditableLayer, boolean>` replaces the old single-value `editableLayer` radio-button. All three layers can be locked/unlocked independently.
- **Lock cascade:** Locking a layer forces its tool-visibility OFF (checkbox unchecked + disabled + lock icon). Unlocking does NOT restore tool visibility.
- **Visibility cascade:** Hiding a layer also forces its tools OFF. Re-showing does NOT restore tools.
- **Tool checkbox disabled** when layer is locked OR hidden.
- **Reset button** restores all 3 layers: visible, unlocked, tools ON.
- Property Inspector was removed from the sidebar — selected plot info is available via the right-click context menu and the top-right selection inspector.

---

## 2. Top Center — Status Banners

These appear conditionally (not always visible).

| Component | Condition | Position |
|-----------|-----------|----------|
| **Connecting Node Banner** | `connectingNodeId !== null` | `absolute top-4 left-1/2 -translate-x-1/2 z-40` |
| **CAD Import Error** | `cadImportError !== null` | `absolute top-20 left-1/2 -translate-x-1/2 z-40` |

Both use `z-40` to float above the left sidebar (`z-30`) and toolbar.

---

## 3. Top Right — Save Controls

**Wrapper:**
```
className="absolute top-4 right-4 sm:right-8 z-30 flex flex-col items-end gap-2"
```

| Sub-component | Description |
|---------------|-------------|
| CadLayoutImportButton | Import CAD layout button |
| Save Button | Green "Save Placed Assets" button |
| Success indicator | Conditional green checkmark |

When `selectedPlots.length > 0`, the **Selected Lots Inspector** also renders at the same position:

```
className="absolute top-4 right-4 sm:right-8 z-30 w-full max-w-xs bg-white/95 backdrop-blur-md ..."
```

This intentionally replaces the save controls when active — it's a focused inspection mode. Only one of these two is visible at any time.

---

## 4. Bottom Center — Drawing Toolbar

```
className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 bg-white/95 backdrop-blur-md rounded-full shadow-[0_12px_36px_rgba(0,0,0,0.16)] border border-slate-200/90 px-6 py-2.5 flex items-center gap-4 transition-all group/toolbar"
```

| Property | Value |
|----------|-------|
| Vertical | `bottom-6` (1.5rem from bottom) |
| Horizontal | `left-1/2 -translate-x-1/2` (centered) |
| z-index | `30` |
| Shape | Pill (`rounded-full`) |
| Height | ~3rem (px-6 + py-2.5 + tool icons) |

**Children (in order):**
1. **Tooltip hint** — `absolute -top-8 left-1/2 -translate-x-1/2` — appears on hover
2. **Select button** — MousePointer2 icon, always visible (no `isToolEnabled`/`isToolVisible` gating)
3. **Pan button** — Hand icon, always visible (no gating)
4. **Divider** — `w-[1px] h-7 bg-slate-200/90`
5. **Tool buttons 1-7** — Standard, Apartment, Ground, Block, Entrance, Point, Border — conditionally rendered via `isToolEnabled('X') && ws.isToolVisible('X')`
6. **Trailing divider** — `w-[1px] h-7 bg-slate-200/90 mx-1`

Select and Pan are **always rendered** in the toolbar. They cannot be hidden by tool-visibility settings or feature flags. This is enforced by rendering them unconditionally (no `isToolEnabled`/`isToolVisible` wrapper).

**Border node instruction box** (conditional, above toolbar):
```
className="absolute bottom-28 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 ..."
```
Positioned at `bottom-28` (7rem) to float above the toolbar (`bottom-6`, ~3rem tall).

---

## 5. Bottom Right — Cursor Coordinate Indicator

```
className="absolute z-[1000] bottom-4 right-4 sm:right-8 px-3 py-1.5 rounded-full bg-black text-emerald-400 text-[11px] font-mono font-bold border border-emerald-900/60 shadow-lg pointer-events-none select-none whitespace-nowrap"
```

| Property | Value |
|----------|-------|
| Vertical | `bottom-4` (1rem from bottom) |
| Horizontal | `right-4 sm:right-8` |
| z-index | `1000` (highest on page) |
| Behavior | `pointer-events-none` — click-through |

---

## 6. Bottom Left — Legend

```
className="absolute bottom-6 left-4 sm:left-8 z-30 flex flex-col items-start gap-3"
```

| Property | Value |
|----------|-------|
| Vertical | `bottom-6` (1.5rem from bottom) |
| Horizontal | `left-4 sm:left-8` |
| z-index | `30` |
| Width | `w-56 sm:w-60` (14-15rem) |

Collapsible via `isLegendOpen` state. Content: plot type color swatches (Available, Reserved, Sold, Walk-in, etc.).

---

## 7. Modal Overlays (Center-Screen)

All modals use `fixed inset-0 z-50` center-screen positioning with a backdrop blur overlay.

| Modal | Condition | Position |
|-------|-----------|----------|
| **Add Cemetery Modal** | `showAddModal` | `fixed inset-0 z-50 flex items-center justify-center` |
| **Delete Cemetery Modal** | `showDeleteCemeteryPrompt` | `fixed inset-0 z-50 flex items-center justify-center` |
| **Edit Cemetery Modal** | `showEditCemeteryModal` | `fixed inset-0 z-50 flex items-center justify-center` |
| **Plot Details Modal** | `editingPlotDetails` | `fixed inset-0 z-50 flex items-center justify-center` |

Each modal has a backdrop (`bg-slate-950/70 backdrop-blur-sm`), a white card, a close button, and entry animation.

---

## 8. Right-Click Context Menu (Dynamic Position)

The right-click plot inspector (`plotContextMenu`) is dynamically positioned adjacent to the right-clicked plot, clamped to viewport bounds. This is the only floating element that uses dynamic positioning.

---

## 9. Z-Index Hierarchy

```
z-[1000]  Cursor indicator (always on top, pointer-events-none)
z-50      All modals (center-screen fixed, with backdrop)
z-40      Connecting node banner, CAD import error (transient banners)
z-30      All persistent panels (left sidebar, toolbar, legend, save controls, standing Select/Pan)
z-20      Border node instruction box (notification)
z-10      Cemetery card overlays (in EngineerHomeScreen, not workspace)
```

---

## 10. Responsive Breakpoints

All `sm:` breakpoints are `sm:left-8` / `sm:right-8` (2rem on ≥640px). Below 640px, panels use `left-4` / `right-4` (1rem).

The left sidebar has `max-w-xs` (20rem) to prevent it from stretching too wide on large screens, and `max-h-[calc(100vh-2rem)] overflow-y-auto` to scroll on short viewports.

---

## 11. Event Propagation

Every floating panel wrapper calls:
```tsx
onMouseDown={(e) => e.stopPropagation()}
onMouseUp={(e) => e.stopPropagation()}
onClick={(e) => e.stopPropagation()}
```
This prevents clicks on panels from triggering map interactions (pan, zoom, plot selection).

The toolbar additionally uses `onDragStart` prevention via its children being `draggable={true}` with `handleDragStart` handlers.

---

## 12. Visual Map

```
 ┌─────────────────────────────────────────────────────────────────┐
 │                                                                 │
 │  ┌─────────────┐                    ┌──────────────────────┐    │
 │  │ Cemetery     │  [Connecting       │  [CAD Import] [Save] │    │
 │  │ Tabs         │   Node Banner]     │                      │    │
 │  ├─────────────┤                    └──────────────────────┘    │
 │  │ ◈ LAYERS     │                                               │
 │  │ [All][None]  │                                               │
 │  │ [Reset]      │                                               │
 │  │   vis tool 🔓│                                               │
 │  │ Plots  👁 ☑  │                                               │
 │  │ Poly   👁 ☑  │                                               │
 │  │ Path   👁 ☑  │                                               │
 │  │              │                                               │
 │  │ ☑ Sel Overlay│                                               │
 │  │ ☑ CAD Preview│                                               │
 │  └─────────────┘                                               │
 │                                                                 │
 │  ┌──────────┐        [Select][Pan] | [1][2][3][4][5][6][7] |   │
 │  │ Legend    │                              ╔═══╗  ● Lat/Lng   │
 │  └──────────┘                              ║ A ║               │
 │                              [Instruction]  ║ W ║               │
 │                                ╔═══╗═══╬═══╬   ║               │
 │                                ║ 1 ║ 2 ║ 3 ║   ║               │
 │                                ║ 5 ║ 6 ║ 7 ║   ║               │
 │                                ╚═══╝═══╚═══╝   ╚═══╝           │
 └─────────────────────────────────────────────────────────────────┘
```

---

## 13. Summary of Changes

| What | Before | After | Why |
|---|---|---|---|
| Sidebar panels | 3 separate → 1 (LayerManagementPanel) | 1 flat LayerManagementPanel (3 rows × 3 controls) | Single source of truth |
| Lock state model | `editableLayer: EditableLayer` (single radio value) | `layerLockState: Record<EditableLayer, boolean>` (independent per layer) | All 3 layers can be locked/unlocked independently |
| Lock cascade | Lock forces tools OFF | Same + visibility cascade: hide layer → tools OFF too | Drawing into invisible layer is confusing UX |
| Selection gating | Any plot selectable | Marquee excludes hidden plots; click selection already filtered | Hidden plots can't be interacted with |
| Drag gating | Any plot draggable | `draggable={... && !isLayerLocked[lotTypeToLayer(plot.lot_type)]}` | Locked layer plots can't be moved |
| Resize/Rotate gating | No lock check | PlotEditorOverlay receives `locked` prop; handles hidden when locked | Locked layer plots can't be resized/rotated |
| Delete gating | Any plot deletable | `removePlot`/`removeMultiplePlots` filter out locked-layer plots; keyboard Delete/Backspace gated | Locked layer plots can't be deleted |
| Marquee selection | All plots in bounding box selected | Hidden plots excluded from MapEventsCapture `plots` prop | Marquee can't select invisible plots |
| Property Inspector | In sidebar | Removed | Redundant with context menu + selection inspector |
| Dead code | LayerVisibilityPanel, EditableLayerPanel, PropertyInspector | Still exist but not imported | Cleaner import graph |

---

## File References

| File | Lines | Description |
|------|-------|-------------|
| `EngineerWorkspacePage.tsx` | 268 | Cursor indicator |
| `EngineerWorkspacePage.tsx` | 443-795 | PlotEditorOverlay (locked prop hides handles) + lotTypeToLayer helper |
| `EngineerWorkspacePage.tsx` | 3638-3649 | Connecting node banner |
| `EngineerWorkspacePage.tsx` | 3651-3691 | Save controls (top-right) |
| `EngineerWorkspacePage.tsx` | 3692-3810 | Left sidebar (cemetery tabs + layer management panel) |
| `EngineerWorkspacePage.tsx` | 3841-3860 | MapEventsCapture — plots filtered by visibility for marquee |
| `EngineerWorkspacePage.tsx` | 4053-4068 | Plot marker visibility filter (rendered markers) |
| `EngineerWorkspacePage.tsx` | 4091-4096 | Marker draggable + dragstart gated on lock state |
| `EngineerWorkspacePage.tsx` | 4437-4540 | Legend (bottom-left) |
| `EngineerWorkspacePage.tsx` | 4577-4773 | Drawing toolbar (bottom-center, with Select/Pan + tools 1-7) |
| `EngineerWorkspacePage.tsx` | 4783-5263 | Right-click context menu (dynamic position) |
| `EngineerWorkspacePage.tsx` | 5266-5391 | Selected lots inspector (top-right) |
| `LayerManagementPanel.tsx` | 1-220 | Flat 3-row panel: vis/tool/lock per layer, lock+visibility cascade |
| `useWorkspaceState.ts` | 1-180 | State hook: layerLockState, lockLayer/unlockLayer, visibility cascade in toggleLayer |
| `types/workspace.ts` | 88-102 | WorkspacePreferences with layerLockState, DEFAULT_LAYER_LOCK_STATE |
