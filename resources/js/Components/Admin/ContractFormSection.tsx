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
    <div className="border-b border-border pb-1.5">
      <h4 className="text-xs font-display font-bold text-foreground uppercase tracking-wider">
        {title}
      </h4>
      {description && (
        <p className="text-[10px] text-muted-fg font-medium mt-0.5">{description}</p>
      )}
    </div>
    {children}
  </div>
);
