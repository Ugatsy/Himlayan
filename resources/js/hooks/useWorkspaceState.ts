import { useState, useCallback, useEffect, useMemo } from 'react';
import {
  type WorkspaceMode,
  type PlacementTool,
  type EditableLayer,
  type LayerVisibility,
  type ToolVisibility,
  type WorkspacePreferences,
  DEFAULT_WORKSPACE_PREFS,
  DEFAULT_TOOL_VISIBILITY,
  DEFAULT_LAYER_LOCK_STATE,
  TOOL_LAYER_MAP,
  STORAGE_KEY,
} from '../types/workspace';

// Reverse map: layer → tools belonging to it
const TOOL_LAYER_MAP_KEYS: Record<EditableLayer, PlacementTool[]> = {
  polygon: ['block', 'border'],
  plots: ['standard', 'apartment', 'ground'],
  pathing: ['entrance', 'point'],
};

function loadPrefs(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WORKSPACE_PREFS;
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    // Migrate legacy editableLayer single-value to new layerLockState
    let lockState = parsed.layerLockState || DEFAULT_LAYER_LOCK_STATE;
    if ('editableLayer' in parsed && typeof (parsed as any).editableLayer === 'string') {
      const legacy = (parsed as any).editableLayer as EditableLayer;
      lockState = {
        polygon: legacy !== 'polygon',
        plots: legacy !== 'plots',
        pathing: legacy !== 'pathing',
      };
    }
    return {
      ...DEFAULT_WORKSPACE_PREFS,
      ...parsed,
      layerLockState: {
        ...DEFAULT_LAYER_LOCK_STATE,
        ...lockState,
      },
      layerVisibility: {
        ...DEFAULT_WORKSPACE_PREFS.layerVisibility,
        ...(parsed.layerVisibility || {}),
        polygonSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.polygonSub, ...(parsed.layerVisibility?.polygonSub || {}) },
        plotSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.plotSub, ...(parsed.layerVisibility?.plotSub || {}) },
        pathSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.pathSub, ...(parsed.layerVisibility?.pathSub || {}) },
      },
      toolVisibility: {
        ...DEFAULT_WORKSPACE_PREFS.toolVisibility,
        ...(parsed.toolVisibility || {}),
      },
    };
  } catch {
    return DEFAULT_WORKSPACE_PREFS;
  }
}

function savePrefs(prefs: WorkspacePreferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* quota exceeded — ignore */ }
}

export function useWorkspaceState() {
  // One localStorage read + JSON.parse per mount. The five initializers below
  // each used to call `loadPrefs()` on their own — five reads, five parses, and
  // five independent chances to disagree if another tab wrote in between.
  const [initialPrefs] = useState<WorkspacePreferences>(loadPrefs);
  const [mode, setMode] = useState<WorkspaceMode>(initialPrefs.mode);
  const [layerLockState, setLayerLockState] = useState<Record<EditableLayer, boolean>>(initialPrefs.layerLockState);
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>(initialPrefs.layerVisibility);
  const [activePlacementTool, setActivePlacementTool] = useState<PlacementTool>(initialPrefs.activePlacementTool);
  const [toolVisibility, setToolVisibility] = useState<ToolVisibility>(initialPrefs.toolVisibility);

  // Persist on every change
  useEffect(() => {
    savePrefs({ mode, layerLockState, layerVisibility, activePlacementTool, toolVisibility });
  }, [mode, layerLockState, layerVisibility, activePlacementTool, toolVisibility]);

  // Mode helpers
  const isSelectMode = mode === 'select';
  const isPanMode = mode === 'pan';
  const isPlaceMode = mode === 'place';

  const setSelectMode = useCallback(() => setMode('select'), []);
  const setPanMode = useCallback(() => setMode('pan'), []);
  const setPlaceMode = useCallback(() => setMode('place'), []);

  // Layer visibility toggles — with cascade: hiding a layer forces its tools OFF
  const toggleLayer = useCallback((key: LayerVisibility extends infer T ? keyof LayerVisibility : never) => {
    if (key === 'polygonSub' || key === 'plotSub' || key === 'pathSub') return;
    setLayerVisibility((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // If hiding this layer, force its tools off
      if (prev[key] && !next[key] && (key === 'polygon' || key === 'plots' || key === 'pathing')) {
        setToolVisibility((tv) => {
          const nt = { ...tv };
          for (const tool of TOOL_LAYER_MAP_KEYS[key as EditableLayer]) nt[tool] = false;
          return nt;
        });
      }
      return next;
    });
  }, []);

  const togglePolygonSub = useCallback((key: 'borderNodes' | 'block' | 'polygonFill' | 'polygonOutline') => {
    setLayerVisibility((prev) => ({
      ...prev,
      polygonSub: { ...prev.polygonSub, [key]: !prev.polygonSub[key] },
    }));
  }, []);

  const togglePlotSub = useCallback((key: 'single' | 'apartment' | 'ground' | 'labels' | 'numbers') => {
    setLayerVisibility((prev) => ({
      ...prev,
      plotSub: { ...prev.plotSub, [key]: !prev.plotSub[key] },
    }));
  }, []);

  const togglePathSub = useCallback((key: 'nodes' | 'connections') => {
    setLayerVisibility((prev) => ({
      ...prev,
      pathSub: { ...prev.pathSub, [key]: !prev.pathSub[key] },
    }));
  }, []);

  // Tool visibility toggle
  const toggleTool = useCallback((tool: PlacementTool) => {
    setToolVisibility((prev) => ({
      ...prev,
      [tool]: !prev[tool],
    }));
  }, []);

  // Derived: is a placement tool visible?
  // Visible = toolVisibility[tool] AND layerVisibility[parentLayer] AND feature flag (checked externally)
  const isToolVisible = useCallback(
    (tool: PlacementTool): boolean => {
      const parentLayer = TOOL_LAYER_MAP[tool];
      return toolVisibility[tool] && layerVisibility[parentLayer];
    },
    [toolVisibility, layerVisibility]
  );

  // Lock a layer: mark locked + force its tools OFF
  const lockLayer = useCallback((layer: EditableLayer) => {
    setLayerLockState((prev) => ({ ...prev, [layer]: true }));
    setToolVisibility((prev) => {
      const next = { ...prev };
      for (const tool of TOOL_LAYER_MAP_KEYS[layer]) next[tool] = false;
      return next;
    });
  }, []);

  // Unlock a layer: mark unlocked (does NOT restore tool visibility)
  const unlockLayer = useCallback((layer: EditableLayer) => {
    setLayerLockState((prev) => ({ ...prev, [layer]: false }));
  }, []);

  // Quick layer controls
  const showAllLayers = useCallback(() => {
    setLayerVisibility({
      polygon: true,
      plots: true,
      pathing: true,
      selectionOverlay: true,
      cadPreview: true,
      referenceImages: true,
      polygonSub: { borderNodes: true, block: true, polygonFill: true, polygonOutline: true },
      plotSub: { single: true, apartment: true, ground: true, labels: true, numbers: true },
      pathSub: { nodes: true, connections: true },
    });
  }, []);

  const hideAllLayers = useCallback(() => {
    setLayerVisibility((prev) => ({
      ...prev,
      polygon: false,
      plots: false,
      pathing: false,
      cadPreview: false,
      referenceImages: false,
      polygonSub: { borderNodes: false, block: false, polygonFill: false, polygonOutline: false },
      plotSub: { single: false, apartment: false, ground: false, labels: false, numbers: false },
      pathSub: { nodes: false, connections: false },
    }));
  }, []);

  const resetLayers = useCallback(() => {
    setLayerVisibility(DEFAULT_WORKSPACE_PREFS.layerVisibility);
    setToolVisibility(DEFAULT_TOOL_VISIBILITY);
    setLayerLockState({ ...DEFAULT_LAYER_LOCK_STATE });
  }, []);

  // Derived: should a given layer type render?
  //
  // Memoized on the underlying flags rather than rebuilt as a fresh object on
  // every render — this is read as `ws.shouldRender` inside the Engineer
  // Workspace's plot-rendering useMemo, and a new object identity every
  // render silently defeats any memoization keyed on it, recomputing the
  // full filter/sort/render pass for all plots on every unrelated re-render.
  const shouldRender = useMemo(
    () => ({
      polygon: layerVisibility.polygon,
      plots: layerVisibility.plots,
      pathing: layerVisibility.pathing,
      selectionOverlay: layerVisibility.selectionOverlay,
      cadPreview: layerVisibility.cadPreview,
      referenceImages: layerVisibility.referenceImages,
    }),
    [
      layerVisibility.polygon,
      layerVisibility.plots,
      layerVisibility.pathing,
      layerVisibility.selectionOverlay,
      layerVisibility.cadPreview,
      layerVisibility.referenceImages,
    ]
  );

  // Derived: is a given layer type locked? Same rationale as `shouldRender`.
  const isLayerLocked = useMemo(
    () => ({
      polygon: layerLockState.polygon,
      plots: layerLockState.plots,
      pathing: layerLockState.pathing,
    }),
    [layerLockState.polygon, layerLockState.plots, layerLockState.pathing]
  );

  return {
    mode,
    setMode,
    isSelectMode,
    isPanMode,
    isPlaceMode,
    setSelectMode,
    setPanMode,
    setPlaceMode,
    layerLockState,
    layerVisibility,
    activePlacementTool,
    setActivePlacementTool,
    toolVisibility,
    toggleTool,
    isToolVisible,
    toggleLayer,
    togglePolygonSub,
    togglePlotSub,
    togglePathSub,
    showAllLayers,
    hideAllLayers,
    resetLayers,
    lockLayer,
    unlockLayer,
    shouldRender,
    isLayerLocked,
  };
}
