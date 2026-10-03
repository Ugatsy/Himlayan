import {
    LayoutDashboard,
    Users,
    ShieldAlert,
    Settings,
    FileText,
    CreditCard,
    CalendarDays,
    MessageSquare,
    MapPinned,
    MapPin,
    Briefcase,
    Scale,
    Ruler,
} from 'lucide-react';
import type { FeaturesConfig, UserRole } from '@/types';

export interface DashboardNavItem {
    name: string;
    path: string;
    icon: React.ElementType;
    /** FeatureService module key, when the route is flag-gated. */
    module?: string;
}

/**
 * Role-scoped navigation, derived from the same role→route mapping the
 * dashboards and layouts already use.
 *
 * /profile is reachable by every role (routes/web.php sits in a plain `auth`
 * group), so this shell resolves navigation from the authenticated session
 * instead of hardcoding one set of links. A user on /profile can always get
 * back to the workspace they came from.
 *
 * NOTE: AdminLayout and RccLayout still declare their own arrays — they own
 * the two role shells and were deliberately left untouched in this pass. This
 * module is the natural consolidation point if they are ever merged.
 */
const adminNav: DashboardNavItem[] = [
    { name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
    { name: 'Audit Logs', path: '/admin/audit', icon: ShieldAlert },
    { name: 'User Accounts', path: '/admin/users', icon: Users },
    { name: 'Control Panel', path: '/admin/control-panel', icon: Settings },
    { name: 'Settings', path: '/admin/settings', icon: Settings },
];

const rccNav: DashboardNavItem[] = [
    { name: 'Dashboard', path: '/rcc/dashboard', icon: LayoutDashboard, module: 'dashboard' },
    { name: 'Contracts', path: '/rcc/contracts', icon: FileText, module: 'contracts' },
    { name: 'Payments', path: '/rcc/payments', icon: CreditCard, module: 'payments' },
    { name: 'Burials', path: '/rcc/burials', icon: CalendarDays, module: 'burials' },
    { name: 'Inquiries', path: '/rcc/inquiries', icon: MessageSquare, module: 'inquiries' },
    { name: 'Plot Assignment', path: '/rcc/assign-plot', icon: MapPinned, module: 'contracts' },
    { name: 'Map', path: '/rcc/map', icon: MapPin, module: 'map' },
    { name: 'Reports', path: '/rcc/reports', icon: Briefcase, module: 'reports' },
    { name: 'Ordinance', path: '/rcc/ordinance', icon: Scale, module: 'ordinance' },
];

const engineerNav: DashboardNavItem[] = [
    { name: 'Engineer Workspace', path: '/engineer', icon: Ruler },
];

/**
 * Navigation for the signed-in role.
 *
 * "My Profile" is intentionally NOT included: the avatar is the single
 * account entry point and it opens AccountMenu, which links to /profile.
 * Repeating it as a nav row made the sidebar noisy for no gain.
 *
 * Unknown or absent roles get nothing — never another role's menu.
 */
export function navItemsForRole(role: UserRole | undefined | null): DashboardNavItem[] {
    switch (role) {
        case 'super_admin':
            return adminNav;
        case 'rcc':
            return rccNav;
        case 'engineer':
            return engineerNav;
        default:
            return [];
    }
}

/**
 * Hide any item whose module is switched off in the Control Panel.
 *
 * `?? true` mirrors FeatureService::isEnabled(), which treats a missing
 * settings row as enabled — only an explicit '0' hides an item. Keeping the
 * default here means the nav can never be stricter than the middleware.
 */
export function filterNavByFeatures(
    items: DashboardNavItem[],
    role: UserRole | undefined | null,
    features: FeaturesConfig | undefined,
): DashboardNavItem[] {
    if (!features) return items;

    return items.filter((item) => {
        if (!item.module) return true;
        // super_admin short-circuits FeatureService::roleCan() to true for
        // every module, so only rcc has a meaningful matrix to read.
        if (role !== 'rcc') return true;

        const roles = features.roles?.rcc;
        const entry = roles?.[item.module as keyof typeof roles];
        if (!(entry?.enabled ?? true)) return false;

        // The map route also carries feature:map on top of the module flag.
        if (item.module === 'map' && !(features.tools?.map?.enabled ?? true)) return false;

        return true;
    });
}

/**
 * Human-readable context for the shell header, derived from the session
 * rather than hardcoded per layout.
 */
export function roleContextFor(role: UserRole | undefined | null): string {
    switch (role) {
        case 'super_admin':
            return 'System Administration';
        case 'rcc':
            return 'RCC Staff Workspace';
        case 'engineer':
            return 'Engineer Workspace';
        default:
            return 'My Account';
    }
}
