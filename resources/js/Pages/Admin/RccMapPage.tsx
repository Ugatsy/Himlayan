import type { ReactNode } from 'react';
import RccLayout from '@/Layouts/RccLayout';
import MemorialMapPage from '@/Pages/Public/MemorialMapPage';

/**
 * RCC view-only map — reuses the public memorial map (read/browse/search)
 * inside the staff sidebar. No map editor tools or mutation endpoints.
 */
export default function RccMapPage() {
  return (
    <div className="h-full min-h-0 -mx-4 -mt-4 -mb-24 lg:-m-6">
      <MemorialMapPage />
    </div>
  );
}

RccMapPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
