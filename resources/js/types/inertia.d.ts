import type { UserRole, FeaturesConfig, MapVisibilityKey, FeatureFlagEntry } from './index';
import type { ReactNode } from 'react';

export interface AuthUser {
    id: string | number;
    name: string;
    full_name?: string;
    email: string;
    role: UserRole;
    email_verified_at: string | null;
    is_active?: boolean;
    department?: string;
    phone?: string;
    address?: string;
    /** Uploaded photo path on the public disk, if the user set one. */
    avatar?: string;
    /** Google profile picture, when Google is linked. Display-only. */
    google_avatar_url?: string | null;
    /** Best available picture: uploaded photo first, then Google. */
    display_avatar_url?: string | null;
    /** Stable per-account colour assigned by the server (User::PROFILE_COLORS). */
    profile_color?: string | null;
}

interface SharedHimlayanPageProps {
    flash?: {
        status?: string;
        error?: string;
        success?: string;
    };
    auth: {
        user: AuthUser | null;
    };
    features?: FeaturesConfig;
    mapVisibility?: Record<MapVisibilityKey, FeatureFlagEntry>;
    /**
     * The full document title for the current URL, built server-side by
     * `App\Support\Seo\PageMeta`. Applied by `app.tsx` with `document.title =`
     * after a client-side navigation, because an Inertia visit swaps only `#app`
     * and never re-renders the Blade layout that owns the `<title>`.
     */
    pageTitle?: string;
    errors?: Record<string, string>;
}

declare module '@inertiajs/core' {
    export interface PageProps {
        [key: string]: unknown;
        flash?: SharedHimlayanPageProps['flash'];
        auth: SharedHimlayanPageProps['auth'];
        features?: FeaturesConfig;
        mapVisibility?: Record<MapVisibilityKey, FeatureFlagEntry>;
        pageTitle?: string;
        errors?: SharedHimlayanPageProps['errors'];
    }
}

declare module '@inertiajs/react' {
    export interface PageProps extends SharedHimlayanPageProps {
        [key: string]: unknown;
    }
}

declare module 'react' {
    interface FunctionComponent<P = {}> {
        layout?: (page: ReactNode) => ReactNode;
    }
}
