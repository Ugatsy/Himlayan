export type WorkspaceMode = 'select' | 'pan' | 'place';

export type PlacementTool =
  | 'standard'
  | 'apartment'
  | 'ground'
  | 'block'
  | 'entrance'
  | 'point'
  | 'border';

export type EditableLayer = 'polygon' | 'plots' | 'pathing';

export type LayerKey =
  | 'polygon'
  | 'plots'
  | 'pathing'
  | 'selectionOverlay'
  | 'cadPreview'
  | 'referenceImages';

export type PlotSubLayer =
  | 'single'
  | 'apartment'
  | 'ground'
  | 'labels'
  | 'numbers';

export type PolygonSubLayer = 'borderNodes' | 'block' | 'polygonFill' | 'polygonOutline';
export type PathSubLayer = 'nodes' | 'connections';

export interface LayerVisibility {
  polygon: boolean;
  plots: boolean;
  pathing: boolean;
  selectionOverlay: boolean;
  cadPreview: boolean;
  referenceImages: boolean;
  polygonSub: Record<PolygonSubLayer, boolean>;
  plotSub: Record<PlotSubLayer, boolean>;
  pathSub: Record<PathSubLayer, boolean>;
}

export const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
  polygon: true,
  plots: true,
  pathing: true,
  selectionOverlay: true,
  cadPreview: true,
  referenceImages: true,
  polygonSub: { borderNodes: true, block: true, polygonFill: true, polygonOutline: true },
  plotSub: { single: true, apartment: true, ground: true, labels: true, numbers: true },
  pathSub: { nodes: true, connections: true },
};

// Per-tool visibility — independent of layerVisibility.
// Select and Pan are NEVER in this object (always available).
export interface ToolVisibility {
  standard: boolean;
  apartment: boolean;
  ground: boolean;
  block: boolean;
  entrance: boolean;
  point: boolean;
  border: boolean;
}

export const DEFAULT_TOOL_VISIBILITY: ToolVisibility = {
  standard: true,
  apartment: true,
  ground: true,
  block: true,
  entrance: true,
  point: true,
  border: true,
};

// Maps each PlacementTool to the layer it belongs to.
// Used to compute derived visibility: tool is visible only if its parent layer is visible.
export const TOOL_LAYER_MAP: Record<PlacementTool, 'polygon' | 'plots' | 'pathing'> = {
  border: 'polygon',
  block: 'polygon',
  standard: 'plots',
  apartment: 'plots',
  ground: 'plots',
  entrance: 'pathing',
  point: 'pathing',
};

export interface WorkspacePreferences {
  mode: WorkspaceMode;
  layerLockState: Record<EditableLayer, boolean>;
  layerVisibility: LayerVisibility;
  activePlacementTool: PlacementTool;
  toolVisibility: ToolVisibility;
}

export const DEFAULT_LAYER_LOCK_STATE: Record<EditableLayer, boolean> = {
  polygon: false,
  plots: false,
  pathing: false,
};

export const DEFAULT_WORKSPACE_PREFS: WorkspacePreferences = {
  mode: 'select',
  layerLockState: DEFAULT_LAYER_LOCK_STATE,
  layerVisibility: DEFAULT_LAYER_VISIBILITY,
  activePlacementTool: 'standard',
  toolVisibility: DEFAULT_TOOL_VISIBILITY,
};

export const STORAGE_KEY = 'himlayan_workspace_prefs';
