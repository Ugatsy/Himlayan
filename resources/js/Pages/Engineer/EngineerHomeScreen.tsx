import React, { useState, useEffect, useRef } from 'react';
import { router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import { Navbar } from '@/Components/Engineer/Navbar';
import type { AuthUser } from '@/types/inertia';
import {
  Plus,
  MapPin,
  Building2,
  Pencil,
  Trash2,
  ArrowRight,
  Search,
  Compass,
  Wrench,
  Loader2,
  Camera,
  Upload,
  Lock,
  Unlock,
} from 'lucide-react';
import { MapContainer, TileLayer, Polygon, Marker, useMap, useMapEvents } from 'react-leaflet';
import { DEFAULT_CEMETERY_ID, DEFAULT_MAP_CENTER, UNASSIGNED_CEMETERY_NAME } from '@/constants/geo';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import CadLayoutImportButton, { type CadImportResult } from '@/Components/Engineer/CadLayoutImportButton';
import { defaultProjectContext, projectCadLayout, type CadBox } from '@/lib/parseCadLayout';

import cemeteryLawnImg from '@/assets/images/cemetery_lawn_gardens_1784913858158.jpg';
import { compressImageToDataUrl } from '@/lib/compressImage';

// Fix Leaflet marker icons
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

interface CemeteryItem {
  id: string;
  name: string;
  location: string;
  polygonCoords: [number, number][];
  geojsonText: string;
  center: [number, number];
  zoom?: number;
  updatedAt?: string;
  plotCount?: number;
  imageUrl?: string;
}

// Helper component for mini map interactions
const MiniMapEventsController: React.FC<{
  center: [number, number];
  isLocked: boolean;
  onCoordsChange: (coords: [number, number]) => void;
  onZoomChange?: (zoom: number) => void;
}> = ({ center, isLocked, onCoordsChange, onZoomChange }) => {
  const map = useMap();

  useEffect(() => {
    if (center) {
      map.setView(center, map.getZoom(), { animate: true });
    }
  }, [center, map]);

  useMapEvents({
    dragend: () => {
      if (!isLocked) {
        const c = map.getCenter();
        onCoordsChange([c.lat, c.lng]);
      }
    },
    click: (e) => {
      if (!isLocked) {
        onCoordsChange([e.latlng.lat, e.latlng.lng]);
        map.panTo(e.latlng);
      }
    },
    zoomend: () => {
      if (onZoomChange) onZoomChange(map.getZoom());
    },
  });

  return null;
};

// Renders the imported CAD boxes as map polygons, centered on the tentative cemetery location.
const CadPreviewBoxes: React.FC<{
  boxes: CadBox[];
  anchorLat: number;
  anchorLng: number;
}> = ({ boxes, anchorLat, anchorLng }) => {
  const projected = projectCadLayout(boxes, defaultProjectContext(anchorLat, anchorLng, 1));
  return (
    <>
      {projected.map((p, idx) => {
        if (!p.width || !p.height) return null;
        const dx = (p.width / 2) * 0.0000035;
        const dy = (p.height / 2) * 0.0000035;
        const rot = (p.rotation * Math.PI) / 180;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const local = [
          [-dx, -dy],
          [dx, -dy],
          [dx, dy],
          [-dx, dy],
        ] as const;
        const corners: [number, number][] = local.map(([lx, ly]) => {
          const rotatedLat = -ly * c + lx * s;
          const rotatedLng = lx * c + ly * s;
          return [p.lat + rotatedLat, p.lng + rotatedLng] as [number, number];
        });
        return (
          <Polygon
            key={idx}
            positions={corners}
            pathOptions={{ color: '#10b981', weight: 1.5, fillColor: '#10b981', fillOpacity: 0.28 }}
          />
        );
      })}
    </>
  );
};

/** Default pin for a new cemetery — the shared map origin, not a second copy. */
const DEFAULT_CENTER: [number, number] = DEFAULT_MAP_CENTER;

export default function EngineerHomeScreen() {
  return <EngineerHomeScreenInner />;
}

const EngineerHomeScreenInner: React.FC = () => {
  const { props } = usePage();
  const user = props.auth.user as AuthUser | null;

  const [cemeteries, setCemeteries] = useState<CemeteryItem[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCemeteryName, setNewCemeteryName] = useState('');
  const [newLocationInput, setNewLocationInput] = useState('');
  const [newCemeteryImage, setNewCemeteryImage] = useState<string>(cemeteryLawnImg);
  const [newCemeteryImageError, setNewCemeteryImageError] = useState('');
  const [isLocationLocked, setIsLocationLocked] = useState<boolean>(false);
  const [locationSuggestions, setLocationSuggestions] = useState<any[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const suppressLocationSearchRef = useRef(false);
  const [selectedCoords, setSelectedCoords] = useState<[number, number] | null>(DEFAULT_CENTER);
  const [miniMapZoom, setMiniMapZoom] = useState(16);

  // Optional CAD layout import for the new cemetery (parsed from a .dxf/.cad file).
  const [cadImport, setCadImport] = useState<CadImportResult | null>(null);
  const [cadImportError, setCadImportError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Cemetery Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingCemetery, setEditingCemetery] = useState<CemeteryItem | null>(null);
  const [editNameInput, setEditNameInput] = useState('');
  const [editLocationInput, setEditLocationInput] = useState('');
  const [editImageInput, setEditImageInput] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [cardViewModes, setCardViewModes] = useState<Record<string, 'photo' | 'map'>>({});
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  // Delete Cemetery Prompt
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [cemeteryToDelete, setCemeteryToDelete] = useState<CemeteryItem | null>(null);
  const [deleteCemeteryConfirmWord, setDeleteCemeteryConfirmWord] = useState('');
  const [deleteCemeteryError, setDeleteCemeteryError] = useState('');

  // Logout Confirmation Modal
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  // Search filter
  const [searchQuery, setSearchQuery] = useState('');

  const fetchCemeteries = async () => {
    try {
      const [mapRes, plotsRes] = await Promise.all([
        window.axios.get('/api/cemetery-map'),
        window.axios.get('/api/plots', { params: { limit: 10000 } }),
      ]);

      const built: CemeteryItem[] = [];

      if (mapRes.data?.success && Array.isArray(mapRes.data.data)) {
        mapRes.data.data.forEach((m: any) => {
          const props2 = m.boundary_data?.features?.[0]?.properties || {};
          const geometry = m.boundary_data?.features?.[0]?.geometry;
          let polygonCoords: [number, number][] = [];
          if (geometry?.type === 'Polygon' && Array.isArray(geometry.coordinates?.[0])) {
            polygonCoords = geometry.coordinates[0]
              .filter((c: any) => Array.isArray(c) && c.length >= 2)
              .map((c: any) => [parseFloat(c[1]), parseFloat(c[0])] as [number, number]);
          }
          const first = polygonCoords[0] || DEFAULT_CENTER;
          const mapLat = parseFloat(m.lat);
          const mapLng = parseFloat(m.lng);
          built.push({
            id: m.cemetery_id || m.id,
            name: props2.name || m.name || UNASSIGNED_CEMETERY_NAME,
            location: m.location || props2.location || '',
            polygonCoords,
            geojsonText: JSON.stringify(m.boundary_data || { type: 'FeatureCollection', features: [] }, null, 2),
            center: !isNaN(mapLat) && !isNaN(mapLng) ? ([mapLat, mapLng] as [number, number]) : first,
            zoom: m.zoom != null ? Number(m.zoom) : undefined,
            imageUrl: m.image || undefined,
            plotCount: 0,
          });
        });
      }

      const plotsList: any[] = plotsRes.data?.data ?? [];
      const hasBaselinePlots = plotsList.some((p: any) => !p.cemetery_id);
      if (built.length === 0 || hasBaselinePlots) {
        const already = built.some((c) => c.id === DEFAULT_CEMETERY_ID);
        if (hasBaselinePlots && !already) {
          built.push({
            id: DEFAULT_CEMETERY_ID,
            name: UNASSIGNED_CEMETERY_NAME,
            location: '',
            polygonCoords: [],
            geojsonText: '',
            center: DEFAULT_CENTER,
            plotCount: plotsList.length,
            imageUrl: undefined,
          });
        }
      }

      // plot counts
      built.forEach((c) => {
        const id = c.id;
        const count = plotsList.filter(
          (p: any) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === id
        ).length;
        c.plotCount = count;
      });

      setCemeteries(built);
    } catch (err) {
      console.error('Error loading engineer cemeteries:', err);
    }
  };

  useEffect(() => {
    fetchCemeteries();
  }, []);

  // Location search effect for OpenStreetMap Nominatim
  useEffect(() => {
    if (suppressLocationSearchRef.current) {
      suppressLocationSearchRef.current = false;
      return;
    }
    if (!newLocationInput || newLocationInput.trim().length < 2) {
      setLocationSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingLocation(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
            newLocationInput
          )}&limit=5`,
          {
            headers: { 'Accept-Language': 'en' },
          }
        );
        const data = await res.json();
        if (Array.isArray(data)) {
          setLocationSuggestions(data);
        }
      } catch (err) {
        console.error('Location search error:', err);
      } finally {
        setIsSearchingLocation(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [newLocationInput]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, isEdit = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isEdit) setEditError('');
    else setNewCemeteryImageError('');

    try {
      const dataUrl = await compressImageToDataUrl(file);
      if (isEdit) {
        setEditImageInput(dataUrl);
      } else {
        setNewCemeteryImage(dataUrl);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read the image. Please try again.';
      if (isEdit) setEditError(message);
      else setNewCemeteryImageError(message);
    }
  };

  const handleCreateCemetery = async () => {
    if (!newCemeteryName.trim()) return;
    const addedName = newCemeteryName.trim();
    const addedLocation = newLocationInput.trim() || 'Solano, Nueva Vizcaya';

    let lat = DEFAULT_CENTER[0];
    let lon = DEFAULT_CENTER[1];

    if (selectedCoords) {
      lat = selectedCoords[0];
      lon = selectedCoords[1];
    } else if (newLocationInput.trim()) {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
            newLocationInput
          )}&limit=1`
        );
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          lat = parseFloat(data[0].lat);
          lon = parseFloat(data[0].lon);
        }
      } catch (e) {
        // fallback
      }
    }

    const newGeoJson = {
      type: 'FeatureCollection',
      features: [],
    };
    const newGeoStr = JSON.stringify(newGeoJson, null, 2);

    const newId = 'cemetery-' + Date.now();

    try {
      await window.axios.post('/api/cemetery-map', {
        name: addedName,
        description: '',
        image: newCemeteryImage || null,
        boundary_data: newGeoJson,
        cemetery_id: newId,
        lat,
        lng: lon,
        location: addedLocation,
        zoom: miniMapZoom,
      });
    } catch (err) {
      console.error('Error persisting new cemetery:', err);
    }

    // Persist any imported CAD layout as draggable/resizable plots on the new cemetery.
    if (cadImport && cadImport.boxes.length > 0) {
      const ctx = defaultProjectContext(lat, lon, 1);
      const projected = projectCadLayout(cadImport.boxes, ctx);
      const createdIds: string[] = [];
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        try {
          const res = await window.axios.post('/api/plots', {
            plot_number: `CAD-${newId.slice(-6)}-${i + 1}`,
            section: 'A',
            lot_type: 'single',
            capacity: 1,
            status: 'available',
            lat: p.lat,
            lng: p.lng,
            width: Math.round(p.width),
            height: Math.round(p.height),
            rotation: Math.round(p.rotation),
            cemetery_id: newId,
            notes: `Imported from CAD layout (${cadImport.fileName})`,
          });
          if (res.data?.success && res.data.data?.id) {
            createdIds.push(res.data.data.id as string);
          }
        } catch (err) {
          console.error('Error persisting imported CAD plot:', err);
        }
      }
      console.info(`Imported ${createdIds.length}/${projected.length} CAD shapes for ${addedName}`);
    }

    const newCemeteryItem: CemeteryItem = {
      id: newId,
      name: addedName,
      location: addedLocation,
      polygonCoords: [],
      geojsonText: newGeoStr,
      center: [lat, lon],
      zoom: miniMapZoom,
      updatedAt: new Date().toISOString(),
      plotCount: 0,
      imageUrl: newCemeteryImage || cemeteryLawnImg,
    };

    setCemeteries((prev) => [...prev, newCemeteryItem]);
    setShowAddModal(false);
    setNewCemeteryName('');
    setNewLocationInput('');
    setNewCemeteryImage(cemeteryLawnImg);
    setIsLocationLocked(false);
    setSelectedCoords(DEFAULT_CENTER);
    setLocationSuggestions([]);

    // Immediately open the newly created cemetery in the map editing workspace!
    router.visit(`/engineer/workspace?cemeteryId=${newId}`);
  };

  const handleOpenCemeteryWorkspace = (cemeteryId: string) => {
    router.visit(`/engineer/workspace?cemeteryId=${cemeteryId}`);
  };

  const handleSaveEdit = async () => {
    if (!editingCemetery || !editNameInput.trim() || editSaving) return;
    const updatedName = editNameInput.trim();
    const updatedLoc = editLocationInput.trim() || editingCemetery.location;

    setEditSaving(true);
    setEditError('');
    try {
      const boundary = JSON.parse(editingCemetery.geojsonText);
      for (const feature of boundary.features ?? []) {
        feature.properties = { ...feature.properties, name: updatedName, location: updatedLoc };
      }
      await window.axios.post('/api/cemetery-map', {
        name: updatedName,
        location: updatedLoc,
        image: editImageInput || editingCemetery.imageUrl || null,
        boundary_data: boundary,
        cemetery_id: editingCemetery.id,
      });
    } catch (err) {
      console.error('Error updating cemetery:', err);
      setEditError('Could not save cemetery details. Please try again.');
      return;
    } finally {
      setEditSaving(false);
    }

    const updatedList = cemeteries.map((c) =>
      c.id === editingCemetery.id
        ? {
            ...c,
            name: updatedName,
            location: updatedLoc,
            imageUrl: editImageInput || c.imageUrl,
            updatedAt: new Date().toISOString(),
          }
        : c
    );

    setCemeteries(updatedList);
    setShowEditModal(false);
    setEditingCemetery(null);
  };

  const handleConfirmDelete = async () => {
    if (!cemeteryToDelete) return;
    // "Unassigned plots" is a client-side bucket, not a cemetery row: there is
    // nothing to delete server-side, and dropping it here would hide every plot
    // that has no cemetery of its own.
    if (cemeteryToDelete.id === DEFAULT_CEMETERY_ID) {
      setShowDeleteModal(false);
      setCemeteryToDelete(null);
      setDeleteCemeteryConfirmWord('');
      setDeleteCemeteryError('');
      return;
    }
    try {
      await window.axios.delete('/api/cemetery-map', {
        data: { cemetery_id: cemeteryToDelete.id },
      });
    } catch (err) {
      console.error('Error deleting cemetery:', err);
      // The card may only disappear once the server has confirmed it. Dropping
      // it here showed a cemetery as deleted while its rows were still there,
      // and the next reload brought it straight back.
      setDeleteCemeteryError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
          'Could not delete the cemetery. Nothing was removed.',
      );
      return;
    }
    const updatedList = cemeteries.filter((c) => c.id !== cemeteryToDelete.id);
    setCemeteries(updatedList);
    setDeleteCemeteryError('');
    setShowDeleteModal(false);
    setCemeteryToDelete(null);
    setDeleteCemeteryConfirmWord('');
  };

  const filteredCemeteries = cemeteries.filter((c) =>
    searchQuery
      ? c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.location.toLowerCase().includes(searchQuery.toLowerCase())
      : true
  );

  return (
    <div className="min-h-screen bg-card font-body text-slate-900 flex flex-col relative selection:bg-emerald-500 selection:text-white">
      {/* Top Header Navigation - Exact same style as Cemetery Map Editing screen */}
      <Navbar onLogout={() => setShowLogoutModal(true)} />

      {/* Main Page Content Area */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 lg:px-12 pt-20 sm:pt-24 pb-12">
        {/* Welcome Header Banner */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200/80 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                <Wrench className="w-3 h-3 text-emerald-600" />
                Engineer Portal
              </span>
              <span className="text-xs text-slate-400">|</span>
              <span className="text-xs font-semibold text-slate-500">
                Logged in as <strong className="text-slate-800">{user?.full_name || 'Cemetery Engineer'}</strong>
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-slate-900 tracking-tight italic">
              Cemetery GIS Workspaces
            </h1>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
              Select an existing cemetery workspace or add a new cemetery to manage GIS perimeters.
            </p>
          </div>

          {/* Search Filter input */}
          <div className="w-full md:w-72 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter cemeteries..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all placeholder:text-slate-400 shadow-xs"
            />
          </div>
        </div>

        {/* Cemeteries Grid Container */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {/* Card 1 (Top Left Corner): "Add a cemetery" Box */}
          <motion.div
            whileHover={{ y: -3, scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              setNewCemeteryName('');
              setNewLocationInput('');
              setNewCemeteryImage(cemeteryLawnImg);
              setNewCemeteryImageError('');
              setIsLocationLocked(false);
              setSelectedCoords(DEFAULT_CENTER);
              setMiniMapZoom(16);
              setShowAddModal(true);
            }}
            className="group relative bg-slate-50/70 hover:bg-emerald-50/30 border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-lg p-4 sm:p-6 flex flex-col items-center justify-center min-h-[220px] sm:min-h-[240px] text-center transition-all cursor-pointer shadow-xs hover:shadow-lg hover:shadow-emerald-500/5 overflow-hidden"
          >
            {/* Top Label */}
            <div className="mb-3">
              <span className="font-display font-extrabold text-slate-800 text-sm sm:text-base tracking-wide group-hover:text-emerald-700 transition-colors">
                Add a cemetery
              </span>
            </div>

            {/* Center Gradient Green Plus Icon */}
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-700 text-white flex items-center justify-center shadow-md shadow-emerald-500/30 group-hover:scale-110 group-hover:shadow-lg transition-all duration-300">
              <Plus className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.5]" />
            </div>
            <p className="text-[11px] text-slate-500 mt-3 group-hover:text-slate-700 font-medium">
              Add picture, address search & fixed map pin
            </p>
          </motion.div>

          {/* Render All Existing Cemetery Cards with Picture & Map Toggle */}
          {filteredCemeteries.map((cem) => {
            const hasPolygon = cem.polygonCoords && cem.polygonCoords.length >= 3;
            const center: [number, number] = cem.center || DEFAULT_CENTER;
            const viewMode = cardViewModes[cem.id] || 'photo';

            return (
              <motion.div
                key={cem.id}
                whileHover={{ y: -3 }}
                className="group bg-card border border-slate-200/90 hover:border-emerald-500 rounded-lg overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col relative min-h-[220px] sm:min-h-[240px]"
              >
                {/* Top Section: Cemetery Picture / Interactive Leaflet Map Preview */}
                <div
                  className="h-36 w-full bg-slate-900 relative overflow-hidden cursor-pointer border-b border-slate-100"
                  onClick={() => handleOpenCemeteryWorkspace(cem.id)}
                >
                  {viewMode === 'photo' ? (
                    <div className="w-full h-full relative">
                      <img
                        src={cem.imageUrl || cemeteryLawnImg}
                        alt={cem.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/20 to-black/20" />
                    </div>
                  ) : (
                    <MapContainer
                      center={center}
                      zoom={cem.zoom ?? 16}
                      zoomControl={false}
                      dragging={false}
                      touchZoom={false}
                      doubleClickZoom={false}
                      scrollWheelZoom={false}
                      attributionControl={false}
                      className="w-full h-full filter saturate-[1.1] contrast-[1.05] group-hover:scale-105 transition-transform duration-500"
                    >
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      {hasPolygon && (
                        <Polygon
                          positions={cem.polygonCoords}
                          pathOptions={{
                            color: '#059669',
                            fillColor: '#10b981',
                            fillOpacity: 0.35,
                            weight: 3,
                          }}
                        />
                      )}
                      <Marker position={center} />
                    </MapContainer>
                  )}

                  {/* Top Left Badge & Photo/Map Toggle Switch */}
                  <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <span className="px-2 py-0.5 bg-slate-900/80 backdrop-blur-md text-emerald-300 border border-emerald-500/30 rounded-full text-[9px] font-bold uppercase tracking-wider flex items-center gap-1 shadow-xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      GIS Ready
                    </span>
                    <button
                      onClick={() =>
                        setCardViewModes((prev) => ({
                          ...prev,
                          [cem.id]: viewMode === 'photo' ? 'map' : 'photo',
                        }))
                      }
                      className="px-2 py-0.5 bg-card/90 hover:bg-card text-slate-800 text-[10px] font-bold rounded-full shadow-md backdrop-blur-md transition-all cursor-pointer flex items-center gap-1"
                      title="Toggle Photo / GIS Map"
                    >
                      {viewMode === 'photo' ? (
                        <>
                          <Compass className="w-3 h-3 text-emerald-600" />
                          <span>View Map</span>
                        </>
                      ) : (
                        <>
                          <Camera className="w-3 h-3 text-emerald-600" />
                          <span>View Photo</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Top Right Quick Action Buttons */}
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1 z-10" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => {
                        setEditingCemetery(cem);
                        setEditNameInput(cem.name);
                        setEditLocationInput(cem.location);
                        setEditImageInput(cem.imageUrl || '');
                        setEditError('');
                        setShowEditModal(true);
                      }}
                      className="p-1.5 bg-card/90 hover:bg-card text-slate-700 hover:text-emerald-700 rounded-full shadow-md backdrop-blur-md transition-all cursor-pointer"
                      title="Edit Cemetery Details"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    {cem.id !== DEFAULT_CEMETERY_ID && (
                      <button
                        onClick={() => {
                          setCemeteryToDelete(cem);
                          setDeleteCemeteryConfirmWord('');
                          setDeleteCemeteryError('');
                          setShowDeleteModal(true);
                        }}
                        className="p-1.5 bg-card/90 hover:bg-card text-slate-700 hover:text-rose-600 rounded-full shadow-md backdrop-blur-md transition-all cursor-pointer"
                        title="Delete Cemetery"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Bottom Map Overlay Details */}
                  <div className="absolute bottom-2 left-2 right-2 text-white z-10 flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-slate-100 flex items-center gap-1 bg-black/60 px-2 py-0.5 rounded-full backdrop-blur-xs line-clamp-1">
                      <MapPin className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                      {cem.location}
                    </span>
                    {typeof cem.plotCount === 'number' && cem.plotCount > 0 && (
                      <span className="text-[10px] font-bold text-slate-100 bg-black/60 px-2 py-0.5 rounded-full backdrop-blur-xs">
                        {cem.plotCount} plots
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Section: Cemetery Information inside white box */}
                <div
                  className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between cursor-pointer"
                  onClick={() => handleOpenCemeteryWorkspace(cem.id)}
                >
                  <div>
                    <h3 className="text-sm sm:text-base font-display font-extrabold text-slate-900 group-hover:text-emerald-700 transition-colors line-clamp-1">
                      {cem.name}
                    </h3>
                  </div>

                  {/* Action Link Button */}
                  <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-emerald-700 group-hover:text-emerald-800 flex items-center gap-1 transition-colors">
                      <span>Edit Map</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">
                      ID: {cem.id.replace('cemetery-', '').slice(0, 8)}
                    </span>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </main>

      {/* Add Cemetery Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-card rounded-lg max-w-xl w-full p-5 sm:p-7 shadow-xl border border-slate-100 relative font-body my-8"
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md">
                    <Plus className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="text-lg font-display font-bold text-slate-900">Add a Cemetery</h3>
                    <p className="text-[11px] text-slate-500">Configure name, cover image, location & fixed GIS pin</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                </button>
              </div>

              <div className="space-y-4">
                {/* Top Section: Cemetery Name Input + Picture Box Side-by-Side */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  {/* Left 2 Cols: Cemetery Name Input */}
                  <div className="sm:col-span-2 space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        Cemetery Name *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="text"
                          placeholder="e.g. Solano Memorial Park"
                          value={newCemeteryName}
                          onChange={(e) => setNewCemeteryName(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 font-bold"
                          autoFocus
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right 1 Col: Picture Upload Box */}
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Cemetery Picture
                    </label>
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, false)}
                      className="hidden"
                    />
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="relative h-20 w-full rounded-xl border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 cursor-pointer overflow-hidden group transition-all flex flex-col items-center justify-center p-1"
                    >
                      {newCemeteryImage ? (
                        <>
                          <img
                            src={newCemeteryImage}
                            alt="Cemetery Preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover rounded-lg"
                          />
                          <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Change</span>
                          </div>
                        </>
                      ) : (
                        <div className="text-center p-2 text-slate-500 group-hover:text-emerald-700">
                          <Camera className="w-5 h-5 mx-auto mb-1 text-emerald-600" />
                          <span className="text-[10px] font-bold block">Upload Photo</span>
                        </div>
                      )}
                    </div>
                    {newCemeteryImageError && (
                      <p role="alert" className="mt-1.5 text-[10px] text-red-600">
                        {newCemeteryImageError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Location / Address Input */}
                <div className="relative z-30">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Location / Address Search
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Search barangay, municipality or location..."
                      value={newLocationInput}
                      onChange={(e) => {
                        setNewLocationInput(e.target.value);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-9 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                    {isSearchingLocation && (
                      <Loader2 className="w-4 h-4 text-emerald-600 animate-spin absolute right-3 top-3" />
                    )}
                  </div>

                  {/* Autocomplete Location Suggestions Dropdown */}
                  {locationSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-slate-200 rounded-xl shadow-xl z-[1000] max-h-48 overflow-y-auto divide-y divide-slate-100">
                      {locationSuggestions.map((item, idx) => (
                        <div
                          key={idx}
                          onClick={() => {
                            suppressLocationSearchRef.current = true;
                            setNewLocationInput(item.display_name);
                            setSelectedCoords([parseFloat(item.lat), parseFloat(item.lon)]);
                            setLocationSuggestions([]);
                          }}
                          className="p-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 cursor-pointer flex items-start gap-2"
                        >
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="line-clamp-2 text-[11px]">{item.display_name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Interactive Mini Map Box below Location Input */}
                <div className="relative z-10">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-emerald-600" />
                      Set Target GIS Location Pin
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsLocationLocked(!isLocationLocked)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isLocationLocked
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200'
                      }`}
                    >
                      {isLocationLocked ? (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>Location Fixed (Locked)</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3 text-amber-700 animate-bounce" />
                          <span>Click to Lock Pin</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Mini Map Container */}
                  <div className="relative h-44 w-full rounded-lg overflow-hidden border border-slate-200 shadow-inner bg-slate-100">
                    <MapContainer
                      center={selectedCoords || DEFAULT_CENTER}
                      zoom={16}
                      zoomControl={false}
                      dragging={!isLocationLocked}
                      touchZoom={!isLocationLocked}
                      doubleClickZoom={!isLocationLocked}
                      scrollWheelZoom={!isLocationLocked}
                      attributionControl={false}
                      className="w-full h-full"
                    >
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <Marker position={selectedCoords || DEFAULT_CENTER} />
                      {cadImport && selectedCoords && cadImport.boxes.length > 0 && (
                        <CadPreviewBoxes
                          boxes={cadImport.boxes}
                          anchorLat={selectedCoords[0]}
                          anchorLng={selectedCoords[1]}
                        />
                      )}
                      <MiniMapEventsController
                        center={selectedCoords || DEFAULT_CENTER}
                        isLocked={isLocationLocked}
                        onCoordsChange={(coords) => setSelectedCoords(coords)}
                        onZoomChange={(zoom) => setMiniMapZoom(zoom)}
                      />
                    </MapContainer>

                    {/* Status Badge Overlay */}
                    <div className="absolute top-2 left-2 z-10 pointer-events-none">
                      {isLocationLocked ? (
                        <span className="px-2.5 py-1 bg-emerald-950/85 text-emerald-300 border border-emerald-500/40 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-md backdrop-blur-md">
                          <Lock className="w-3 h-3 text-emerald-400" />
                          <span>Target Location Fixed</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 bg-amber-950/85 text-amber-300 border border-amber-500/40 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-md backdrop-blur-md">
                          <Unlock className="w-3 h-3 text-amber-400" />
                          <span>Drag or click map to adjust pin</span>
                        </span>
                      )}
                    </div>

                    {/* Coords Footer Overlay */}
                    <div className="absolute bottom-2 left-2 right-2 z-10 pointer-events-none flex items-center justify-between text-[10px] text-white bg-slate-950/70 backdrop-blur-md px-2.5 py-1 rounded-lg border border-slate-800">
                      <span className="font-mono">
                        Lat: {selectedCoords?.[0]?.toFixed(5)}, Lng: {selectedCoords?.[1]?.toFixed(5)}
                      </span>
                      <span className="font-bold text-emerald-400">
                        {isLocationLocked ? 'Fixed Location' : 'Draggable'}
                      </span>
                    </div>

                    {/* Optional CAD layout import below the coords strip */}
                    <div className="absolute bottom-11 left-2 right-2 z-10 flex items-center justify-between gap-2">
                      <CadLayoutImportButton
                        onImport={(result) => {
                          setCadImport(result);
                          setCadImportError(null);
                        }}
                        onError={(message) => setCadImportError(message)}
                        label={
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-700 text-white text-[10px] font-bold shadow-md border border-emerald-400/40 transition-colors">
                            <Upload className="w-3 h-3" />
                            Import Layout (DXF/CAD)
                          </span>
                        }
                      />
                      {cadImport && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/80 text-emerald-300 text-[10px] font-bold border border-emerald-500/30 max-w-[55%] truncate">
                          <Compass className="w-3 h-3 shrink-0" />
                          <span className="truncate">{cadImport.boxes.length} shapes from {cadImport.fileName}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setCadImport(null);
                              setCadImportError(null);
                            }}
                            className="ml-0.5 text-emerald-200 hover:text-white shrink-0 cursor-pointer"
                            title="Remove imported layout"
                          >
                            ×
                          </button>
                        </span>
                      )}
                    </div>
                    {cadImportError && (
                      <div className="absolute bottom-11 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-lg bg-red-600/95 text-white text-[10px] font-bold shadow-md max-w-[90%] truncate">
                        {cadImportError}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 mt-6 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreateCemetery}
                  disabled={!newCemeteryName.trim()}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Workspace</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Cemetery Name / Picture / Details Modal */}
      <AnimatePresence>
        {showEditModal && editingCemetery && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm ">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card rounded-lg max-w-md w-full max-h-[90dvh] overflow-y-auto p-6 shadow-xl border border-slate-100 font-body"
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                <h3 className="text-lg font-display font-bold text-slate-900 flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-emerald-600" />
                  Edit Cemetery
                </h3>
                <button
                  onClick={() => setShowEditModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-full"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                </button>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold uppercase text-slate-700 mb-1">Cemetery Name</label>
                  <input
                    type="text"
                    value={editNameInput}
                    onChange={(e) => setEditNameInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-bold uppercase text-slate-700 mb-1">Location</label>
                  <input
                    type="text"
                    value={editLocationInput}
                    onChange={(e) => setEditLocationInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-bold uppercase text-slate-700 mb-1">Update Cemetery Picture</label>
                  <input
                    type="file"
                    ref={editFileInputRef}
                    accept="image/*"
                    onChange={(e) => handleImageUpload(e, true)}
                    className="hidden"
                  />
                  <div
                    onClick={() => editFileInputRef.current?.click()}
                    className="relative h-20 w-full rounded-xl border border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50 cursor-pointer overflow-hidden flex items-center justify-center"
                  >
                    {editImageInput ? (
                      <img src={editImageInput} alt="Preview" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-slate-500 font-semibold flex items-center gap-1">
                        <Camera className="w-4 h-4 text-emerald-600" /> Click to Upload Photo
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {editError && <p role="alert" className="mt-3 text-xs text-red-600">{editError}</p>}
              <div className="flex items-center justify-end gap-2 mt-6 pt-3 border-t border-slate-100">
                <button
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-xl border text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveEdit}
                  disabled={!editNameInput.trim() || editSaving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
                >
                  {editSaving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {showDeleteModal && cemeteryToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm ">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card rounded-lg max-w-sm w-full p-6 shadow-xl border border-slate-100 font-body text-center"
            >
              <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center mb-4">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-display font-bold text-slate-900 mb-2">
                Delete "{cemeteryToDelete.name}"?
              </h3>
              <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                Are you sure you want to remove this cemetery workspace? All boundary nodes and mapped plot data assigned to this cemetery will be cleared.
              </p>
              <div className="mb-6 text-left">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                  Type <span className="font-mono font-bold text-rose-600 select-none">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  value={deleteCemeteryConfirmWord}
                  onChange={(e) => setDeleteCemeteryConfirmWord(e.target.value)}
                  placeholder="Type DELETE"
                  autoComplete="off"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-rose-500 focus:bg-card transition-all"
                />
              </div>
              {deleteCemeteryError && (
                <p className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700 text-left leading-relaxed">
                  {deleteCemeteryError}
                </p>
              )}
              <div className="flex items-center justify-center gap-3">
                <button
                  onClick={() => {
                    setShowDeleteModal(false);
                    setDeleteCemeteryConfirmWord('');
                    setDeleteCemeteryError('');
                  }}
                  className="px-5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmDelete}
                  disabled={deleteCemeteryConfirmWord.trim().toUpperCase() !== 'DELETE'}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Yes, Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Logout Prompt Modal */}
      <AnimatePresence>
        {showLogoutModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm ">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card rounded-lg max-w-sm w-full p-6 shadow-xl border border-slate-100 font-body text-center"
            >
              <h3 className="text-lg font-display font-bold text-slate-900 mb-2">Confirm Logout</h3>
              <p className="text-xs text-slate-500 mb-6">Are you sure you want to sign out of the engineer portal?</p>
              <div className="flex items-center justify-center gap-3">
                <button
                  onClick={() => setShowLogoutModal(false)}
                  className="px-5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    setShowLogoutModal(false);
                    router.post('/logout');
                  }}
                  className="px-5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold shadow-md"
                >
                  Logout
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
