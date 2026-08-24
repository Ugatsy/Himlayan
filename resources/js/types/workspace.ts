export type WorkspaceMode = 'select' | 'pan';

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
  | 'cadPreview';

export type PlotSubLayer =
  | 'single'
  | 'apartment'
  | 'ground'
  | 'block'
  | 'labels'
  | 'numbers';

export type PolygonSubLayer = 'borderNodes' | 'polygonFill' | 'polygonOutline';
export type PathSubLayer = 'nodes' | 'connections';

export interface LayerVisibility {
  polygon: boolean;
  plots: boolean;
  pathing: boolean;
  selectionOverlay: boolean;
  cadPreview: boolean;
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
  polygonSub: { borderNodes: true, polygonFill: true, polygonOutline: true },
  plotSub: { single: true, apartment: true, ground: true, block: true, labels: true, numbers: true },
  pathSub: { nodes: true, connections: true },
};

export interface WorkspacePreferences {
  mode: WorkspaceMode;
  editableLayer: EditableLayer;
  layerVisibility: LayerVisibility;
  activePlacementTool: PlacementTool;
}

export const DEFAULT_WORKSPACE_PREFS: WorkspacePreferences = {
  mode: 'select',
  editableLayer: 'plots',
  layerVisibility: DEFAULT_LAYER_VISIBILITY,
  activePlacementTool: 'standard',
};

export const STORAGE_KEY = 'himlayan_workspace_prefs';
