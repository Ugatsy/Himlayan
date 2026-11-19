import type { ReactNode } from 'react';
import CemeteryAdminLayout from '@/Layouts/CemeteryAdminLayout';
import MemorialMapPage from '@/Pages/Public/MemorialMapPage';

/**
 * Cemetery Admin view-only map — reuses the public memorial map (read/browse/search)
 * inside the staff sidebar. No map editor tools or mutation endpoints.
 */
export default function CemeteryAdminMapPage() {
  return (
    <div className="h-full min-h-0 -mx-4 -mt-4 -mb-24 lg:-m-6">
      <MemorialMapPage />
    </div>
  );
}

CemeteryAdminMapPage.layout = (page: ReactNode) => <CemeteryAdminLayout>{page}</CemeteryAdminLayout>;
