import React from 'react';

interface WorkspaceFieldProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ElementType;
  className?: string;
  emptyValue?: string;
}

export default function WorkspaceField({
  label,
  value,
  icon: Icon,
  className = '',
  emptyValue = '—',
}: WorkspaceFieldProps) {
  const displayValue = value ?? emptyValue;

  return (
    <div className={`flex items-start gap-2 ${className}`}>
      {Icon && <Icon className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />}
      <div className="min-w-0 flex-1">
        <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block">{label}</span>
        <span className="text-[11px] font-bold text-slate-900 block mt-0.5 break-words">{displayValue}</span>
      </div>
    </div>
  );
}
