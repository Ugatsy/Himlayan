import React, { useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Lock,
  Unlock,
  Trash2,
  Eye,
  EyeOff,
  GripVertical,
  ChevronDown,
  ChevronUp,
  Plus,
  FlipHorizontal,
  FlipVertical,
} from 'lucide-react';
import type { ReferenceImage } from '../../types';

interface ReferenceImagesPanelProps {
  images: ReferenceImage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUpdate: (id: string, fields: Partial<ReferenceImage>) => void;
  onDelete: (id: string) => void;
  onUpload: (file: File) => void;
  isUploading: boolean;
}

const ReferenceImagesPanel: React.FC<ReferenceImagesPanelProps> = ({
  images,
  selectedId,
  onSelect,
  onUpdate,
  onDelete,
  onUpload,
  isUploading,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUpload(file);
      e.target.value = '';
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  return (
    <div
      className="bg-primary/95 backdrop-blur-md rounded-xl p-3 shadow-xl border border-primary-dark w-full"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <ImageIcon size={13} className="text-violet-300" />
          <span className="text-xs font-bold text-primary-fg uppercase tracking-wider">Reference Images</span>
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={isUploading}
          className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-violet-600/80 text-white hover:bg-violet-500 transition-colors disabled:opacity-50"
          title="Upload reference image (PNG/JPG/WebP)"
        >
          <Plus size={12} />
          {isUploading ? 'Uploading...' : 'Add'}
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Image list */}
      {images.length === 0 ? (
        <div className="text-[11px] text-primary-fg/60 text-center py-4">
          No reference images yet.
          <br />
          Click <span className="text-violet-300 font-bold">+ Add</span> to upload a cemetery layout image.
        </div>
      ) : (
        <div className="space-y-1.5">
          {images.map((img) => {
            const isExpanded = expandedId === img.id;
            const isActive = selectedId === img.id;

            return (
              <div
                key={img.id}
                className={`rounded-lg transition-all ${
                  isActive
                    ? 'bg-violet-500/20 border border-violet-400/50'
                    : 'bg-primary-fg/5 border border-transparent hover:border-primary-fg/20'
                }`}
              >
                {/* Image row */}
                <div
                  className="flex items-center gap-2 px-2 py-1.5 cursor-pointer"
                  onClick={() => onSelect(img.id)}
                >
                  <GripVertical size={12} className="text-primary-fg/40 shrink-0" />

                  {/* Thumbnail */}
                  <div className="w-8 h-8 rounded bg-primary-dark overflow-hidden shrink-0">
                    <img
                      src={img.image_path.startsWith('http') ? img.image_path : `/storage/${img.image_path}`}
                      alt={img.name}
                      className="w-full h-full object-cover"
                      style={{ opacity: (img.opacity ?? 50) / 100 }}
                    />
                  </div>

                  {/* Name + status */}
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold text-primary-fg truncate">{img.name}</div>
                    <div className="flex items-center gap-1.5 text-[9px] text-primary-fg/60">
                      {img.locked ? (
                        <span className="flex items-center gap-0.5"><Lock size={9} className="text-amber-400" /> Locked</span>
                      ) : (
                        <span className="flex items-center gap-0.5"><Unlock size={9} className="text-green-400" /> Unlocked</span>
                      )}
                      <span>Opacity {Math.round(img.opacity ?? 50)}%</span>
                    </div>
                  </div>

                  {/* Expand toggle */}
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleExpand(img.id); }}
                    className="text-primary-fg/50 hover:text-primary-fg transition-colors"
                  >
                    {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>

                {/* Expanded controls */}
                {isExpanded && (
                  <div className="px-2 pb-2 space-y-2">
                    {/* Opacity slider */}
                    <div>
                      <label className="text-[10px] text-primary-fg/60 font-medium">Opacity</label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(img.opacity ?? 50)}
                        onChange={(e) => onUpdate(img.id, { opacity: Number(e.target.value) })}
                        className="w-full h-1.5 mt-1 rounded-full appearance-none bg-primary-dark accent-violet-400 cursor-pointer"
                      />
                    </div>

                    {/* Rotation */}
                    <div>
                      <label className="text-[10px] text-primary-fg/60 font-medium">Rotation {Math.round(img.rotation ?? 0)}°</label>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={Math.round(img.rotation ?? 0)}
                        onChange={(e) => onUpdate(img.id, { rotation: Number(e.target.value) })}
                        className="w-full h-1.5 mt-1 rounded-full appearance-none bg-primary-dark accent-violet-400 cursor-pointer"
                      />
                    </div>

                    {/* Action buttons */}
                    <div className="flex gap-1 flex-wrap">
                      <button
                        onClick={() => onUpdate(img.id, { locked: !img.locked })}
                        className={`flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded transition-colors ${
                          img.locked
                            ? 'bg-amber-600/30 text-amber-300 hover:bg-amber-600/50'
                            : 'bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20'
                        }`}
                      >
                        {img.locked ? <Unlock size={10} /> : <Lock size={10} />}
                        {img.locked ? 'Unlock' : 'Lock'}
                      </button>

                      <button
                        onClick={() => onUpdate(img.id, { visible: !img.visible })}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20 transition-colors"
                      >
                        {img.visible ? <EyeOff size={10} /> : <Eye size={10} />}
                        {img.visible ? 'Hide' : 'Show'}
                      </button>

                      <button
                        onClick={() => onUpdate(img.id, { flip_horizontal: !img.flip_horizontal })}
                        className={`flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded transition-colors ${
                          img.flip_horizontal ? 'bg-violet-600/40 text-violet-300' : 'bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20'
                        }`}
                        title="Flip Horizontal"
                      >
                        <FlipHorizontal size={10} />
                      </button>

                      <button
                        onClick={() => onUpdate(img.id, { flip_vertical: !img.flip_vertical })}
                        className={`flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded transition-colors ${
                          img.flip_vertical ? 'bg-violet-600/40 text-violet-300' : 'bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20'
                        }`}
                        title="Flip Vertical"
                      >
                        <FlipVertical size={10} />
                      </button>

                      <button
                        onClick={() => {
                          if (confirm(`Delete "${img.name}"?`)) onDelete(img.id);
                        }}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-red-600/20 text-red-400 hover:bg-red-600/40 transition-colors ml-auto"
                      >
                        <Trash2 size={10} />
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ReferenceImagesPanel;
