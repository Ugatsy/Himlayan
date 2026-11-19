export type UserRole = 'super_admin' | 'cemetery_admin' | 'engineer';

export type AdminModuleKey = 'dashboard' | 'contracts' | 'reports' | 'map' | 'ordinance';

export type PublicToolKey = 'map' | 'inquirer_form' | 'inquirer_family_lot';

export type EngineerToolKey =
  | 'standard'
  | 'apartment'
  | 'ground'
  | 'block'
  | 'entrance'
  | 'point'
  | 'border';

export type MapVisibilityKey = 'prices' | 'deceased_names' | 'dates' | 'available' | 'occupied';

export interface FeatureFlagEntry {
    label: string;
    description: string;
    enabled: boolean;
}

export interface RoleModuleEntry {
    label: string;
    enabled: boolean;
}

export interface FeaturesConfig {
    tools: Record<PublicToolKey, FeatureFlagEntry>;
    map_visibility: Record<MapVisibilityKey, FeatureFlagEntry>;
    roles: Partial<Record<Exclude<UserRole, 'super_admin'>, Record<AdminModuleKey, RoleModuleEntry>>>;
    engineer_tools: Record<EngineerToolKey, FeatureFlagEntry>;
    admin_modules: Array<FeatureFlagEntry & { key: AdminModuleKey }>;
}

export type PlotStatus = 'available' | 'occupied' | 'full';

/**
 * Lot types that persist in the `plots` table — real, sellable burial lots.
 * GIS markers (border / path / entrance / block) live in their own tables
 * (`border_nodes`, `path_nodes`) and are only unified with this union for
 * shared rendering/drag logic in the map views.
 */
export type BurialLotType = 'single' | 'family' | 'apartment';

/** Marker-only types persisted outside the plots table. */
export type GisMarkerType = 'path' | 'border' | 'entrance' | 'block';

/** UI-side discriminator across burial lots + GIS markers on the map editor. */
export type LotType = BurialLotType | GisMarkerType;

export type ContractType = 'new' | 'renewal';

export type PaymentType = 'cash' | 'installment';

export type ContractStatus =
  | 'draft'
  | 'for_plot_assignment'
  | 'permit_issued'
  | 'rental_computed'
  | 'paid'
  | 'pending_approval'
  | 'approved'
  | 'released'
  | 'active'
  | 'completed'
  | 'cancelled';

export type AssignmentStatus = 'unassigned' | 'assigned' | 'verified';

export type InquiryStatus = 'pending' | 'contacted' | 'approved' | 'rejected' | 'completed' | 'closed';

export type BurialStatus = 'scheduled' | 'completed' | 'cancelled';

export type PaymentMethod = 'cash' | 'installment';

export type OrdinancePeriod = 'pre_2002' | '2002_2013' | '2013_present';

export type InstallmentStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';

export type PlanType = 'burial' | 'funeral' | 'memorial';

export type UserNotificationType = 'burial_reminder' | 'installment_due' | 'overdue' | 'system' | 'inquiry' | 'occupation';

export interface User {
    id: string;
    email: string;
    full_name: string;
    title?: string;
    role: UserRole;
    is_active: boolean;
    avatar?: string;
    department?: string;
    phone?: string;
    address?: string;
    /** How the account authenticates (backend: required on create). */
    auth_method?: 'google' | 'password' | 'both';
    /** True until the user completes their first password setup/verification. */
    must_set_password?: boolean;
    /** Null until the user verifies their email (invite redemption or Google sign-in). */
    email_verified_at?: string | null;
    /** True when a Google identity is linked to this account. */
    google_linked?: boolean;
    /** True when a local password exists (false for Google-only accounts). */
    has_password?: boolean;
    /** True while an unused, unexpired password invite exists for this account. */
    has_pending_invite?: boolean;
    last_login_at?: string | null;
    /** Most recent authenticated request, refreshed at most once a minute. */
    last_seen_at?: string | null;
    createdAt?: string;
    updatedAt?: string;
    created_at?: string;
    updated_at?: string;
}

export interface Client {
    id: string;
    full_name: string;
    first_name?: string | null;
    last_name?: string | null;
    middle_name?: string | null;
    contact_number: string;
    email?: string;
    address?: string;
    address_no?: string | null;
    street?: string | null;
    barangay?: string | null;
    municipality?: string | null;
    id_number?: string;
    id_type?: string;
    createdAt: string;
    updatedAt: string;
    created_at?: string;
    updated_at?: string;
}

export interface Plot {
    id: string;
    plot_number: string;
    name?: string;
    section: string;
    lat?: number;
    lng?: number;
    /**
     * Server-side plots only persist `BurialLotType`. The GIS marker values
     * here exist purely for the map editor's unified local state; they are
     * routed to border_nodes / path_nodes by the gisApi persistence helpers.
     */
    lot_type: LotType;
    /** Business classification driving pricing: fixed fee vs per-sqm. */
    lot_kind?: 'individual' | 'family';
    /** Visual structure of the lot (independent of its business kind). */
    lot_view?: 'single' | 'ground' | 'apartment';
    /** Authoritative burial width in meters — never derived from map geometry. */
    actual_width_m?: number;
    /** Authoritative burial length in meters. */
    actual_length_m?: number;
    /** Authoritative burial area in sq m (width x length, stored server-side). */
    actual_area_sqm?: number;
    /** Price snapshot from the active municipal ordinance at assignment time. */
    ordinance_price?: number;
    /** How the ordinance price was computed (rate formula reference). */
    ordinance_reference?: string;
    /** The ordinances-table row that produced the price snapshot. */
    ordinance_id?: number | null;
    capacity: number;
    /** Apartment structures: number of stack positions shown on the map. */
    stacks_count?: number | null;
    status: PlotStatus;
    /** Computed: authoritatively derived from contracts (may differ from raw DB status). */
    computed_status: PlotStatus;
    /** Computed: number of slots occupied by active contracts. */
    occupant_count?: number;
    /** Computed: remaining capacity before the plot is full. */
    remaining_capacity?: number;
    /** Computed: occupants list padded with "Available" up to capacity. */
    occupants?: Array<{ label: string; contract_id?: string; contract_number?: string }>;
    /** Computed: full contracts with deceased record details for this plot. */
    occupying_contracts?: Array<{
        id: string;
        contract_number?: string;
        status?: string;
        /** Apartment stack (niche) section, e.g. "A" — null off an apartment lot. */
        section?: string | null;
        deceased?: {
            id?: string;
            full_name?: string | null;
            date_of_birth?: string | null;
            date_of_death?: string | null;
            data_status?: string | null;
        } | null;
    }>;
    /** Computed: contracts that do NOT occupy a slot (draft/cancelled/for_plot_assignment). */
    held_contracts?: Array<{
        id: string;
        contract_number: string | null;
        status: string;
        deceased: { id: string; full_name: string | null } | null;
    }>;
    /** Computed: true when a deceased record is linked directly to this plot. */
    has_direct_deceased?: boolean;
    /** Computed: plot-linked deceased records with no contract. */
    direct_deceased_records?: Array<{
        id: string;
        full_name: string | null;
        first_name: string | null;
        last_name: string | null;
        date_of_birth: string | null;
        date_of_death: string | null;
        data_status: string | null;
        is_verified: boolean;
        /** See occupying_contracts' matching field. */
        section?: string | null;
    }>;
    /**
     * PlotOccupancyService::summary() — only present on a single-plot fetch
     * (GET /api/plots/{id}), never on the bulk list (N+1 risk). See
     * Plot::getOccupancySummaryAttribute()'s docblock.
     */
    occupancy_summary?: {
        plot_id: string;
        deceased_count: number;
        qualifying_contract_count: number;
        historically_confirmed_draft_count: number;
        direct_deceased_count: number;
        occupying_direct_deceased_count: number;
        occupied_spaces: number;
        allocated_or_reserved_spaces: number;
        used_capacity: number;
        remaining_capacity: number;
        capacity: number;
        computed_status: PlotStatus;
    };
    price?: number;
    nearest_path_node_id?: string;
    notes?: string;
    width?: number;
    height?: number;
    rotation?: number;
    /** Ordered polygon vertices for block-type markers. Each entry is [lat, lng]. */
    polygon_vertices?: Array<[number, number]>;
    color?: string;
    /**
     * Whether a walkway node may be traversed. Non-walkable nodes are excluded
     * from the routing graph entirely (stairs, closed spurs, maintenance only).
     */
    is_accessible?: boolean;
    cemetery_id?: string;
    block_id?: string;
    border_id?: string;
    createdAt?: string;
    updatedAt?: string;
    created_at?: string;
    updated_at?: string;
}

/**
 * One row of PlotController's `auto_matched` array, returned by
 * POST/PUT /api/plots(/bulk) — the real result of the automatic
 * contract/deceased-record matching triggered by a plot create or an
 * identity change (plot_number/block_id/cemetery_id). A row carries either
 * `contract_id` or `deceased_record_id`, never both.
 */
export interface AutoMatchResult {
    unlinked?: boolean;
    contract_id?: string;
    deceased_record_id?: string;
    assigned: boolean;
    plot_number?: string;
    reason?: 'ambiguous_plot_number' | 'capacity_exceeded' | string;
}

export interface PathNode {
    id: string;
    lat: number;
    lng: number;
    node_label?: string;
    is_accessible: boolean;
    /** `path` = walkway node, `entrance` = gate / access point. */
    node_type: 'path' | 'entrance';
    /** Marker box rotation in degrees (map editor rendering). */
    rotation?: number;
    width?: number;
    height?: number;
    color?: string;
    cemetery_id?: string;
}

export type BorderNodeType = 'cemetery_boundary' | 'block_border' | 'section_border';

export interface BorderNode {
    id: string;
    cemetery_id?: string;
    section?: string;
    border_type: BorderNodeType;
    label?: string;
    sequence: number;
    lat: number;
    lng: number;
    /** Geometry retained for block_border rectangles (legacy block boxes). */
    width?: number;
    height?: number;
    rotation?: number;
    /** Ordered polygon vertices for block_border. Each entry is [lat, lng]. */
    vertices?: Array<[number, number]>;
    color?: string;
}

export interface PlotConnection {
    id: string;
    cemetery_id?: string;
    from_plot_id: string;
    to_plot_id: string;
    from_plot?: Plot;
    to_plot?: Plot;
}

/** Reference image overlay for the maps (reference_images table). */
export interface ReferenceImage {
    id: string;
    cemetery_id?: string;
    name: string;
    image_path: string;
    center_lat: number;
    center_lng: number;
    width_m: number;
    height_m: number;
    rotation: number;
    opacity: number;
    locked: boolean;
    visible: boolean;
    public_visible: boolean;
    z_index: number;
    flip_horizontal: boolean;
    flip_vertical: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface BurialPermit {
    id: string;
    contract_id: string;
    permit_number: string;
    deceased_name?: string;
    date_of_birth?: string;
    date_of_death?: string;
    death_certificate_number?: string;
    burial_permit_fee?: number;
    status: 'issued' | 'used' | 'cancelled';
    issued_by?: string;
    issued_at?: string;
    notes?: string;
    created_at?: string;
}

export type ContractFeeType = 'penalty' | 'surcharge' | 'adjustment' | 'permit_to_construct' | 'other';

export interface ContractAdditionalFee {
    id: string;
    contract_id: string;
    fee_type: ContractFeeType;
    amount: number;
    description?: string | null;
    added_by?: string | null;
    addedByUser?: User | null;
    created_at?: string;
    updated_at?: string;
}

export interface Contract {
    id: string;
    contract_number?: string;
    amount_paid?: number;
    balance_remaining?: number;
    client_id: string;
    client?: Client;
    inquiry_id?: string | null;
    inquiry?: Inquiry | null;
    plot_id: string;
    plot?: Plot;
    space_number?: string;
    contract_date: string;
    contract_type: ContractType;
    commencement_date?: string;
    original_commencement_date?: string;
    original_expiration_date?: string;
    expiration_date?: string;
    total_amount: number;
    payment_type: PaymentType;
    ordinance_period?: OrdinancePeriod;
    lot_type?: 'individual' | 'family';
    lot_view?: 'single' | 'apartment' | 'ground';
    lot_area?: number;
    dimension?: string;
    lot_count?: number;
    location?: string;
    legacy_plot_location?: string | null;
    deceased_name_new?: string;
    deceased_name_old?: string;
    died_on_new?: string;
    died_on_old?: string;
    born_on_new?: string;
    or_number?: string;
    date_paid?: string;
    collected_by?: string;
    status: ContractStatus;
    term_status?: 'active' | 'expiring_soon' | 'expired' | 'renewed';
    renewal_count?: number;
    prepared_by?: string | User | null;
    prepared_by_name?: string;
    prepared_by_title?: string;
    preparedBy?: User;
    approved_by_superadmin_at?: string;
    death_certificate_number?: string;
    approved_by_treasurer_at?: string;
    approved_by_mayor_at?: string;
    reapproved_by_treasurer_at?: string;
    reapproved_by_mayor_at?: string;
    additional_fees_total?: number;
    additional_fees?: ContractAdditionalFee[];
    assignment_status?: AssignmentStatus | null;
    assigned_at?: string | null;
    assigned_by?: string | null;
    verified_at?: string | null;
    verified_by?: string | null;
    assignedByUser?: User | null;
    verifiedByUser?: User | null;
    import_batch_id?: string | null;
    importBatch?: ImportBatch | null;
    workflow_reset_at?: string | null;
    /** Predecessor in the renewal chain (null = original contract). */
    renewed_from_contract_id?: string | null;
    renewal_kind?: 'renew_only' | 'renew_new_deceased' | null;
    term_years?: number | null;
    gross_rental?: number | null;
    prepaid_credit_years?: number | null;
    prepaid_credit_amount?: number | null;
    /** Authoritative server-computed next action for list badges. */
    next_action?: import('./workspace-state').WorkspaceNextAction | null;
    /** Latest renewal reminder recorded for this contract's plot, if any. */
    renewal_email?: {
        type: 'renewal' | 'renewal_expires_today' | 'renewal_overdue';
        status: 'sent' | 'failed';
        sent_at: string;
        /** false = reminder recorded but the client has no email on file. */
        email_on_file: boolean;
    } | null;
    /** Earliest date this contract may be renewed (10-year ordinance gate). */
    renewal_available_at?: string | null;
    /** Server-computed renewal eligibility — never derive this client-side. */
    can_renew?: boolean;
    /** Forward-renewal fee for the plot (active ordinance, 10-year term). */
    renewal_fee?: number | null;
    installment_schedules?: InstallmentSchedule[];
    payments?: Payment[];
    burials?: Burial[];
    burial_permit?: BurialPermit | null;
    deceased_record?: DeceasedRecord | null;
    deceased_records?: DeceasedRecord[];
    createdAt: string;
    created_at?: string;
}

export interface DeceasedRecord {
    id: string;
    full_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    middle_initial?: string | null;
    gender?: string | null;
    date_of_birth?: string | null;
    date_of_death?: string | null;
    contract_id?: string | null;
    plot_id?: string | null;
    inquiry_id?: string | null;
    data_status?: string | null;
    is_verified?: boolean;
    notes?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface DeceasedSearchResult {
    id: string;
    full_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    middle_initial?: string | null;
    gender?: string | null;
    date_of_birth?: string | null;
    date_of_death?: string | null;
    contract_id?: string | null;
    plot_id?: string | null;
    inquiry_id?: string | null;
    data_status?: string | null;
    is_verified?: boolean;
    notes?: string | null;
    created_at?: string;
    updated_at?: string;
    contract?: {
        id: string;
        contract_number: string | null;
        client?: { id: string; full_name: string; contact_number?: string | null } | null;
        plot?: { id: string; plot_number: string; section: string; lot_type: string } | null;
    } | null;
}

export interface Inquiry {
    id: string;
    client_id: string;
    client?: Client;
    full_name?: string;
    inquirer_first_name?: string;
    inquirer_last_name?: string;
    inquirer_middle_initial?: string;
    inquirer_gender?: string;
    contact_number?: string;
    additional_contact_numbers?: string[];
    email?: string;
    additional_emails?: string[];
    informant_address_no?: string;
    informant_address_street?: string;
    informant_address_brgy?: string;
    informant_address_town?: string;
    plot_id?: string;
    plot?: Plot;
    contract?: Contract;
    cemetery_id?: string;
    cemetery_name?: string;
    lot_type?: 'single' | 'family';
    lot_count?: number;
    quoted_price?: number;
    certificate_of_death?: string;
    inquiry_date: string;
    requested_burial_date?: string;
    deceased_name?: string;
    deceased_first_name?: string;
    deceased_last_name?: string;
    deceased_middle_initial?: string;
    deceased_gender?: string;
    deceased_date_of_birth?: string;
    deceased_date_of_death?: string;
    message?: string;
    status: InquiryStatus;
    processed_by?: string;
    processed_at?: string;
    createdAt: string;
    created_at?: string;
}

export interface Burial {
    id: string;
    plot_id?: string;
    plot?: Plot;
    contract_id: string;
    contract?: Contract;
    deceased_name: string;
    deceased_name_new?: string;
    date_of_birth?: string;
    date_of_death?: string;
    date_of_death_new?: string;
    burial_date: string;
    burial_status: BurialStatus;
    scheduled_by?: string;
    approved_at?: string;
    notes?: string;
    ledger_number?: string;
    tomb_lot_no?: string;
    tomb_lot_letter?: string;
    tomb_size?: string;
    date_paid?: string;
    receipt_number?: string;
    amount_paid?: number | string;
    term_begin?: string;
    term_end?: string;
    informant_name?: string;
    informant_address?: string;
    informant_address_no?: string;
    informant_address_street?: string;
    informant_address_brgy?: string;
    informant_address_town?: string;
    remarks?: string;
    section?: string;
    death_certificate_number?: string;
    af_number?: string;
    af_date?: string;
    createdAt: string;
    created_at?: string;
}

export interface Payment {
    id: string;
    contract_id: string;
    contract?: Contract;
    amount: number;
    payment_date: string;
    payment_method: PaymentMethod;
    receipt_number?: string;
    collected_by?: string;
    notes?: string;
    /** Structured informant rows captured at renewal time. */
    informants?: Array<Record<string, unknown>> | null;
    /** Existing-client contact/email snapshot for a renewal payment. */
    client_contacts?: { contact_numbers?: string[]; emails?: string[] } | null;
    import_batch_id?: string | null;
    createdAt: string;
    created_at?: string;
}

export interface InstallmentSchedule {
    id: string;
    contract_id: string;
    contract?: Contract;
    due_date: string;
    amount_due: number;
    amount_paid: number;
    status: InstallmentStatus;
    paid_at?: string;
    createdAt: string;
    created_at?: string;
}

export interface UserNotification {
    id: string;
    user_id?: string;
    type: UserNotificationType;
    title: string;
    body?: string;
    link?: string;
    is_read: boolean;
    scheduled_at?: string;
    createdAt: string;
    created_at?: string;
}

export interface ActivityLog {
    id: string;
    user_id?: string;
    user_email?: string;
    action: string;
    module: string;
    description: string;
    ip_address?: string;
    /** 'high' for blocked route-access attempts (security events). */
    risk_level?: 'high' | 'low' | null;
    attempted_url?: string | null;
    createdAt: string;
    created_at?: string;
}

export interface ImportBatch {
    id: string;
    source_file: string;
    file_type?: string;
    user_id?: string;
    rows_total: number;
    rows_imported: number;
    rows_skipped: number;
    errors?: string[] | null;
    status?: string;
    created_at?: string;
    updated_at?: string;
    unassigned_count?: number;
    assigned_count?: number;
    verified_count?: number;
}

export interface CemeteryMap {
    id: string;
    cemetery_id?: string | null;
    name: string;
    description?: string;
    boundary_data: any;
    image?: string | null;
    lat?: number | null;
    lng?: number | null;
    location?: string | null;
    zoom?: number | null;
    created_by?: string;
    createdAt: string;
    created_at?: string;
}

export interface PathStep {
    nodeId: string;
    lat: number;
    lng: number;
    /**
     * Human name for this step, or null when the walkway node carries no
     * label. The routing service deliberately leaves an unlabelled walkway node
     * null rather than falling back to its id, so a caller must never render
     * this without first deciding what to say when it is missing.
     */
    label?: string | null;
    /**
     * The walkway node's own name, preserved unchanged even after `label` has
     * been turned into a sentence.
     *
     * `condenseSteps` decides what to merge by asking whether a node was named
     * at all, and a rewritten sentence always looks named, so nothing would ever
     * collapse. The raw value is what that decision is made from.
     */
    nodeLabel?: string | null;
    distanceFromPrevious: number;
    /**
     * Display class of a condensed step, assigned by `condenseSteps()`:
     * the gate the walk starts from, a leg along the walkway, or the short
     * final step off the walkway onto the visitor's lot.
     */
    kind?: 'gate' | 'walk' | 'approach';
}
