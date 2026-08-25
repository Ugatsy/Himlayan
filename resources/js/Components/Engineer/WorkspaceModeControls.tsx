import React from 'react';
import { MousePointer2, Hand } from 'lucide-react';
import type { WorkspaceMode } from '../../types/workspace';

interface WorkspaceModeControlsProps {
  mode: WorkspaceMode;
  onSetMode: (mode: WorkspaceMode) => void;
  className?: string;
}

const WorkspaceModeControls: React.FC<WorkspaceModeControlsProps> = ({ mode, onSetMode, className }) => {
  return (
    <div className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      <button
        onClick={() => onSetMode('select')}
        title="Select (A)"
        className={`w-10 h-10 flex items-center justify-center rounded-lg border transition-all ${
          mode === 'select'
            ? 'bg-blue-600 text-white border-blue-500 shadow-lg shadow-blue-600/30'
            : 'bg-white/90 text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800'
        }`}
      >
        <MousePointer2 size={18} />
      </button>
      <button
        onClick={() => onSetMode('pan')}
        title="Pan (W)"
        className={`w-10 h-10 flex items-center justify-center rounded-lg border transition-all ${
          mode === 'pan'
            ? 'bg-amber-500 text-white border-amber-400 shadow-lg shadow-amber-500/30'
            : 'bg-white/90 text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800'
        }`}
      >
        <Hand size={18} />
      </button>
    </div>
  );
};

export default WorkspaceModeControls;
