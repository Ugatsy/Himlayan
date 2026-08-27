import React, { ReactNode } from 'react';

interface ContractFormSectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export const ContractFormSection: React.FC<ContractFormSectionProps> = ({
  title,
  description,
  children,
}) => (
  <div className="space-y-3">
    <div className="border-b border-slate-100 pb-1.5">
      <h4 className="text-xs font-heading font-bold text-slate-800 uppercase tracking-wider">
        {title}
      </h4>
      {description && (
        <p className="text-[10px] text-slate-400 font-medium mt-0.5">{description}</p>
      )}
    </div>
    {children}
  </div>
);
