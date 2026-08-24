import { useState, useCallback, useEffect } from 'react';
import {
  type WorkspaceMode,
  type PlacementTool,
  type EditableLayer,
  type LayerVisibility,
  type WorkspacePreferences,
  DEFAULT_WORKSPACE_PREFS,
  STORAGE_KEY,
} from '../types/workspace';

function loadPrefs(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WORKSPACE_PREFS;
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    return {
      ...DEFAULT_WORKSPACE_PREFS,
      ...parsed,
      layerVisibility: {
        ...DEFAULT_WORKSPACE_PREFS.layerVisibility,
        ...(parsed.layerVisibility || {}),
        polygonSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.polygonSub, ...(parsed.layerVisibility?.polygonSub || {}) },
        plotSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.plotSub, ...(parsed.layerVisibility?.plotSub || {}) },
        pathSub: { ...DEFAULT_WORKSPACE_PREFS.layerVisibility.pathSub, ...(parsed.layerVisibility?.pathSub || {}) },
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
  const [mode, setMode] = useState<WorkspaceMode>(() => loadPrefs().mode);
  const [editableLayer, setEditableLayer] = useState<EditableLayer>(() => loadPrefs().editableLayer);
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>(() => loadPrefs().layerVisibility);
  const [activePlacementTool, setActivePlacementTool] = useState<PlacementTool>(() => loadPrefs().activePlacementTool);

  // Persist on every change
  useEffect(() => {
    savePrefs({ mode, editableLayer, layerVisibility, activePlacementTool });
  }, [mode, editableLayer, layerVisibility, activePlacementTool]);

  // Mode helpers
  const isSelectMode = mode === 'select';
  const isPanMode = mode === 'pan';

  const setSelectMode = useCallback(() => setMode('select'), []);
  const setPanMode = useCallback(() => setMode('pan'), []);

  // Layer visibility toggles
  const toggleLayer = useCallback((key: LayerVisibility extends infer T ? keyof LayerVisibility : never) => {
    setLayerVisibility((prev) => {
      if (key === 'polygonSub' || key === 'plotSub' || key === 'pathSub') return prev;
      return { ...prev, [key]: !prev[key] };
    });
  }, []);

  const togglePolygonSub = useCallback((key: 'borderNodes' | 'polygonFill' | 'polygonOutline') => {
    setLayerVisibility((prev) => ({
      ...prev,
      polygonSub: { ...prev.polygonSub, [key]: !prev.polygonSub[key] },
    }));
  }, []);

  const togglePlotSub = useCallback((key: 'single' | 'apartment' | 'ground' | 'block' | 'labels' | 'numbers') => {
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

  // Quick layer controls
  const showAllLayers = useCallback(() => {
    setLayerVisibility({
      polygon: true,
      plots: true,
      pathing: true,
      selectionOverlay: true,
      cadPreview: true,
      polygonSub: { borderNodes: true, polygonFill: true, polygonOutline: true },
      plotSub: { single: true, apartment: true, ground: true, block: true, labels: true, numbers: true },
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
      polygonSub: { borderNodes: false, polygonFill: false, polygonOutline: false },
      plotSub: { single: false, apartment: false, ground: false, block: false, labels: false, numbers: false },
      pathSub: { nodes: false, connections: false },
    }));
  }, []);

  const resetLayers = useCallback(() => {
    setLayerVisibility(DEFAULT_WORKSPACE_PREFS.layerVisibility);
  }, []);

  const lockAllLayers = useCallback(() => {
    setEditableLayer('polygon');
    setMode('select');
    // We don't actually lock visibility, just editing
  }, []);

  const unlockCurrentLayer = useCallback(() => {
    // Already the current editable layer — no-op
  }, []);

  // Derived: should a given layer type render?
  const shouldRender = {
    polygon: layerVisibility.polygon,
    plots: layerVisibility.plots,
    pathing: layerVisibility.pathing,
    selectionOverlay: layerVisibility.selectionOverlay,
    cadPreview: layerVisibility.cadPreview,
  };

  // Derived: is a given layer type editable?
  const isEditable = {
    polygon: editableLayer === 'polygon',
    plots: editableLayer === 'plots',
    pathing: editableLayer === 'pathing',
  };

  return {
    mode,
    setMode,
    isSelectMode,
    isPanMode,
    setSelectMode,
    setPanMode,
    editableLayer,
    setEditableLayer,
    layerVisibility,
    activePlacementTool,
    setActivePlacementTool,
    toggleLayer,
    togglePolygonSub,
    togglePlotSub,
    togglePathSub,
    showAllLayers,
    hideAllLayers,
    resetLayers,
    lockAllLayers,
    unlockCurrentLayer,
    shouldRender,
    isEditable,
  };
}
