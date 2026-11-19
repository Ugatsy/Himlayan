import React from 'react';
import { usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import type { Plot } from '@/types';
import ContractEditForm from '@/Components/Contracts/ContractEditForm';
import type { Contract } from '@/types';
import CemeteryAdminLayout from '@/Layouts/CemeteryAdminLayout';

interface OrdinanceRateRow {
  max_year: number | null;
  start_year?: number | null;
  annual: number;
  decade?: number | null;
  label?: string;
}

interface ContractEditPageProps {
  contract: Contract;
  plots: Plot[];
  cemeteryMaps: { id: string; name: string; cemetery_id: string | null }[];
  cemeteryAdminStaff: { id: string; name: string; title: string | null }[];
  ordinanceFees: {
    individual_rates?: OrdinanceRateRow[];
    family_rates?: OrdinanceRateRow[];
    family_lot_rate?: number;
    new_lot_fee?: number;
  };
}

export default function ContractEditPage() {
  const { contract, plots, cemeteryMaps, cemeteryAdminStaff, ordinanceFees } =
    usePage().props as unknown as ContractEditPageProps;

  return (
    <ContractEditForm
      contract={contract}
      plots={plots}
      cemeteryMaps={cemeteryMaps}
      cemeteryAdminStaff={cemeteryAdminStaff}
      ordinanceFees={ordinanceFees}
    />
  );
}

ContractEditPage.layout = (page: ReactNode) => <CemeteryAdminLayout>{page}</CemeteryAdminLayout>;
