import { useEffect, useState } from 'react';
import type { Inquiry } from '@/types';

/**
 * Municipality → barangay reference data for the inquiry dialogs.
 *
 * `activeMunicipality` is whatever the open dialog currently has selected; pass
 * an empty string to release the barangay list. Loading is tracked separately so
 * the dialogs can disable the cascade until the municipalities arrive.
 */
export function useAddressOptions(activeMunicipality: string) {
    const [municipalities, setMunicipalities] = useState<string[]>([]);
    const [barangays, setBarangays] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;

        const fetchMunicipalities = async () => {
            try {
                const res = await window.axios.get('/api/inquirer/municipalities');
                if (!cancelled && res.data?.success) {
                    setMunicipalities(res.data.data);
                }
            } catch (err) {
                console.error('Error fetching municipalities:', err);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void fetchMunicipalities();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!activeMunicipality) {
            setBarangays([]);
            return;
        }

        let cancelled = false;

        const fetchBarangays = async () => {
            try {
                const res = await window.axios.get('/api/inquirer/barangays', {
                    params: { municipality: activeMunicipality },
                });
                if (!cancelled && res.data?.success) {
                    setBarangays(res.data.data);
                }
            } catch (err) {
                console.error('Error fetching barangays:', err);
            }
        };

        void fetchBarangays();
        return () => {
            cancelled = true;
        };
    }, [activeMunicipality]);

    return { municipalities, barangays, loading };
}

/**
 * A stored town or barangay may predate the current reference lists. Keeping
 * the original visible as a disabled option means editing an unrelated field
 * cannot silently wipe the address.
 */
export function staleAddressValues(
    inquiry: Inquiry,
    municipalities: string[],
): { townLegacy: string; brgyLegacy: string } {
    const town = inquiry.informant_address_town || '';
    const brgy = inquiry.informant_address_brgy || '';
    return {
        townLegacy: municipalities.includes(town) ? '' : town,
        brgyLegacy: '',
    };
}
