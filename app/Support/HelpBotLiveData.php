<?php

namespace App\Support;

use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;

/**
 * Live database lookups for the AI Help Bot (POST /api/help-bot).
 *
 * The bot answers from the user guide, and this class lets it additionally
 * quote real records — a contract's balance, a lot's geometry — but ONLY
 * what the asking user's role is allowed to see. The RBAC decision happens
 * here, server-side, before anything is sent to the AI provider:
 *
 *   - cemetery_admin / super_admin: full contract and lot records (client, status,
 *     amounts, assignment).
 *   - engineer: contract/financial questions never touch the database —
 *     the prompt receives an "Access Denied" line instead; lot lookups are
 *     allowed with every money field and contract reference stripped.
 *
 * The result is a plain-text block the controller injects under a
 * "LIVE DATABASE RESULTS:" heading, or null when the message contains
 * nothing lookup-shaped — an empty database section on ordinary guide
 * questions would invite the model to answer "couldn't find the record"
 * to how-to questions.
 */
class HelpBotLiveData
{
    /**
     * The exact sentence the model is told to treat as a permission wall.
     * tests/Feature/HelpBotTest.php pins it end-to-end.
     */
    public const ACCESS_DENIED = 'Access Denied. The user is an Engineer and cannot view contract/financial data.';

    /**
     * Opens every allowed-role block. A live probe against gpt-4o-mini
     * showed the model refusing correct balance answers — reciting the
     * denial rule — whenever the prompt only *mentioned* 'Access Denied'
     * somewhere: small models pattern-match on the word instead of
     * checking the section. An explicit verdict line, and a prompt rule
     * keyed to the section *beginning* with the denial, fixed it
     * deterministically. Pinned by HelpBotTest + the live RBAC probe.
     */
    public const PERMISSION_GRANTED = "Permission: the user's role is allowed to see these records. When the LIVE DATABASE RESULTS contain records, answer from them directly — never refuse a question the data answers.";

    /** One message can name at most this many records of each kind. */
    private const MAX_LOOKUPS = 3;

    /**
     * HMC-2026-5305 (the live format) and HMC-5305 (legacy import) both
     * occur, so the year segment is optional.
     */
    private const CONTRACT_PATTERN = '/\bHMC-(?:\d{4}-)?\d{3,6}\b/i';

    /**
     * Lot names are the plot numbers drawn on the map: A-113, B-115,
     * C-114 — letters, a dash, digits. Case-insensitive because users type
     * "a-113"; the lookup itself compares UPPER() to UPPER().
     */
    private const LOT_PATTERN = '/\b[A-Z]{1,4}-\d{1,4}\b/i';

    /**
     * Words that mean the user wants a record's numbers, not a guide
     * answer. Kept deliberately narrow — a bare "contract" or "payment"
     * occurs in ordinary how-to questions, which is exactly what the
     * how-to gate below protects.
     */
    private const FINANCIAL_PATTERN = '/\b(balance|balances|amount due|payments?|paid|billing|invoice|financials?|price|how much|peso|₱|contract status|contract number|contract no|which contract|what contract|contract occup\w*|clients?)\b/iu';

    /** How-to phrasing is a guide question even when it mentions money. */
    private const HOW_TO_PATTERN = '/\bhow (?:do|can|to)\b|\bwhere (?:do|can|am) (?:i|we)\b|\bsteps to\b/iu';

    /** "How many …", "total", "count", "number of". */
    private const COUNT_PATTERN = '/\b(how many|how much|total|count|number of)\b/iu';

    /** A status directly before a subject: "available plots", "pending contracts". */
    private const COUNT_SUBJECT_PATTERN = '/\b(?:available|occupied|full|pending|approved|draft|paid|released|cancelled|canceled)\s+(?:plots?|lots?|contracts?)\b/iu';

    /** Plot statuses staff ask about, in the computed-status vocabulary. */
    private const PLOT_STATUS_KEYWORDS = ['available', 'occupied', 'full'];

    /**
     * Message keyword => contracts.status value. Order matters only for
     * which keyword wins first when two map to the same status.
     */
    private const CONTRACT_STATUS_KEYWORDS = [
        'pending approval' => Contract::STATUS_PENDING_APPROVAL,
        'pending' => Contract::STATUS_PENDING_APPROVAL,
        'approved' => Contract::STATUS_APPROVED,
        'draft' => Contract::STATUS_DRAFT,
        'paid' => Contract::STATUS_PAID,
        'released' => Contract::STATUS_RELEASED,
        'cancelled' => Contract::STATUS_CANCELLED,
        'canceled' => Contract::STATUS_CANCELLED,
        'permit' => Contract::STATUS_PERMIT_ISSUED,
        'rental' => Contract::STATUS_RENTAL_COMPUTED,
        'assignment' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
    ];

    /**
     * Candidate prefixes that are never lot names: "HMC" (a bare HMC-2026
     * left behind by a partial contract number) and English months, which
     * casual uppercase typing turns into "MAY-2026"-shaped tokens.
     *
     * @var array<int, string>
     */
    private const LOT_SKIP_PREFIXES = ['HMC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

    /**
     * Build the LIVE DATABASE RESULTS body for one message, or null when
     * the message is a pure guide question.
     */
    public static function for(?User $user, string $message): ?string
    {
        $canSeeRecords = in_array((string) $user?->role, [User::ROLE_CEMETERY_ADMIN, User::ROLE_SUPER_ADMIN], true);
        $contractNumbers = self::contractNumbers($message);
        $lotNames = self::lotNames($message);
        $asksFinancially = self::asksForFinancialData($message);
        $counts = self::countRequests($message);
        $asksDeceasedList = self::asksForDeceasedList($message);

        if ($contractNumbers === [] && $lotNames === [] && ! $asksFinancially && $counts === null && ! $asksDeceasedList) {
            return null;
        }

        $lines = [];

        // Contract counts are contract data: they hit the same wall as a
        // contract balance question. One denial line per message, whatever
        // combination of identifiers, money words and counts triggered it.
        $deniedContractData = ! $canSeeRecords
            && ($contractNumbers !== [] || $asksFinancially || ($counts !== null && $counts['contracts'] !== null) || $asksDeceasedList);

        if ($deniedContractData) {
            $lines[] = $user?->role === User::ROLE_ENGINEER
                ? self::ACCESS_DENIED
                : 'Access Denied. This account cannot view contract or financial data.';
        }

        if ($counts !== null) {
            // Plot counts are open to every role — engineers plan against
            // them — while contract counts follow the gate above.
            if ($counts['plots'] !== null) {
                $lines = array_merge($lines, self::plotCountLines($counts['plots']));
            }

            if ($counts['contracts'] !== null && $canSeeRecords) {
                $lines = array_merge($lines, self::contractCountLines($counts['contracts']));
            }
        }

        foreach ($contractNumbers as $number) {
            if (! $canSeeRecords) {
                continue; // blocked roles never reach the database for contracts
            }

            $lines[] = self::contractResult($number);
        }

        foreach ($lotNames as $lot) {
            $lines[] = self::lotResult($lot, ! $canSeeRecords);
        }

        if ($asksDeceasedList && $canSeeRecords) {
            $lines[] = self::deceasedListResult();
        }

        if ($lines === []) {
            // cemetery_admin/super_admin asking about money without naming a record:
            // tell the model to ask for the identifier instead of guessing.
            $lines[] = 'No contract number or lot name was found in the message. Records can only be looked up by contract number (for example HMC-2026-1234) or by lot name.';
        }

        if ($canSeeRecords) {
            // Verdict first (see PERMISSION_GRANTED): the denial rule keys
            // off the block *beginning* with 'Access Denied', so an
            // allowed-role block must begin unambiguously with this line.
            array_unshift($lines, self::PERMISSION_GRANTED);
        }

        return implode("\n\n", $lines);
    }

    /**
     * Contract numbers mentioned in the message, uppercased and unique.
     *
     * @return array<int, string>
     */
    private static function contractNumbers(string $message): array
    {
        preg_match_all(self::CONTRACT_PATTERN, $message, $matches);

        $numbers = array_map(
            static fn (string $match): string => strtoupper($match),
            array_values(array_unique($matches[0]))
        );

        return array_slice($numbers, 0, self::MAX_LOOKUPS);
    }

    /**
     * Lot names (plot numbers) mentioned in the message, unique.
     *
     * @return array<int, string>
     */
    private static function lotNames(string $message): array
    {
        // Contract numbers are removed first so their "HMC-2026" prefix can
        // never be re-read as a lot name.
        $rest = (string) preg_replace(self::CONTRACT_PATTERN, ' ', $message);

        preg_match_all(self::LOT_PATTERN, $rest, $matches);

        $lots = [];
        foreach ($matches[0] as $candidate) {
            $upper = strtoupper($candidate);

            if (in_array(explode('-', $upper, 2)[0], self::LOT_SKIP_PREFIXES, true)) {
                continue;
            }

            $lots[strtolower($upper)] = $upper; // unique, order preserved
        }

        return array_slice(array_values($lots), 0, self::MAX_LOOKUPS);
    }

    /**
     * Whether the message asks for record data (balance, price, client,
     * contract status, …). How-to phrasing wins: "How do I record a
     * payment?" is a guide question, not a data request.
     */
    private static function asksForFinancialData(string $message): bool
    {
        if (preg_match(self::HOW_TO_PATTERN, $message) === 1) {
            return false;
        }

        return preg_match(self::FINANCIAL_PATTERN, $message) === 1;
    }

    /**
     * Whether the message asks to list/show deceased names.
     */
    private static function asksForDeceasedList(string $message): bool
    {
        if (preg_match('/\bdeceased\b/iu', $message) !== 1) {
            return false;
        }

        return preg_match('/\b(list|names|who|show|all|records?)\b/iu', $message) === 1;
    }

    /**
     * Which aggregate counts the message asks for, keyed by subject, or
     * null when it asks for none. An empty status list means "the subject
     * in general" — a total plus the common plot statuses, or a per-status
     * breakdown for contracts.
     *
     * Detection is deliberately phrase-based ("how many", "total", "count",
     * or a status directly before a subject like "available plots"). The
     * queries behind it are written in PHP below — the model never authors
     * SQL and never sees a query builder.
     *
     * @return array{plots: array<int, string>|null, contracts: array<int, string>|null}|null
     */
    private static function countRequests(string $message): ?array
    {
        $asksAboutQuantity = preg_match(self::COUNT_PATTERN, $message) === 1
            || preg_match(self::COUNT_SUBJECT_PATTERN, $message) === 1;

        if (! $asksAboutQuantity) {
            return null;
        }

        $plots = preg_match('/\b(?:plots?|lots?)\b/iu', $message) === 1
            ? self::plotStatusesIn($message)
            : null;
        $contracts = preg_match('/\bcontracts?\b/iu', $message) === 1
            ? self::contractStatusesIn($message)
            : null;

        if ($plots === null && $contracts === null) {
            return null; // a quantity about something the bot keeps no count of
        }

        return ['plots' => $plots, 'contracts' => $contracts];
    }

    /**
     * Plot statuses named in the message, in the computed-status
     * vocabulary (available / occupied / full).
     *
     * @return array<int, string>
     */
    private static function plotStatusesIn(string $message): array
    {
        $statuses = [];

        foreach (self::PLOT_STATUS_KEYWORDS as $status) {
            if (preg_match('/\b'.$status.'\b/iu', $message) === 1) {
                $statuses[] = $status;
            }
        }

        return $statuses;
    }

    /**
     * Contract statuses named in the message, deduplicated and capped so a
     * status-listing message cannot turn the block into a stat dump.
     *
     * @return array<int, string>
     */
    private static function contractStatusesIn(string $message): array
    {
        $statuses = [];

        foreach (self::CONTRACT_STATUS_KEYWORDS as $keyword => $status) {
            if (! in_array($status, $statuses, true)
                && preg_match('/\b'.preg_quote($keyword, '/').'\b/iu', $message) === 1) {
                $statuses[] = $status;
            }
        }

        return array_slice($statuses, 0, 5);
    }

    /**
     * Count lines for plots. The counts use the computed-status scopes —
     * available / occupied / full are derived from live contract rows —
     * not the raw plots.status column: that column is a denormalized cache
     * that may be stale, and the map and the occupancy reports read the
     * computed value, so the bot must agree with what those screens show.
     *
     * @param  array<int, string>  $statuses  empty = "plots in general"
     * @return array<int, string>
     */
    private static function plotCountLines(array $statuses): array
    {
        if ($statuses === []) {
            $lines = ['- Total plots: '.Plot::count()];
            $statuses = ['available', 'occupied'];
        } else {
            $lines = [];
        }

        foreach ($statuses as $status) {
            $lines[] = '- '.ucfirst($status).' plots: '.Plot::wherePlotStatus($status)->count();
        }

        return $lines;
    }

    /**
     * Count lines for contracts: the statuses named in the message, or a
     * total plus a per-status breakdown when none were named.
     *
     * @param  array<int, string>  $statuses
     * @return array<int, string>
     */
    private static function contractCountLines(array $statuses): array
    {
        if ($statuses !== []) {
            $lines = [];

            foreach ($statuses as $status) {
                $lines[] = '- Contracts ('.$status.'): '.Contract::where('status', $status)->count();
            }

            return $lines;
        }

        $byStatus = Contract::query()
            ->selectRaw('status, COUNT(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status');

        $lines = ['- Total contracts: '.$byStatus->sum()];

        if ($byStatus->isNotEmpty()) {
            $lines[] = '- Contracts by status: '.$byStatus
                ->map(static fn ($count, $status): string => $status.' '.$count)
                ->implode(', ');
        }

        return $lines;
    }

    /**
     * The record block for one contract number. Only called for roles that
     * passed the RBAC gate above.
     */
    private static function contractResult(string $number): string
    {
        $contract = Contract::query()
            ->with(['client', 'plot'])
            ->whereRaw('UPPER(contract_number) = ?', [$number])
            ->first();

        if ($contract === null) {
            return "No contract found with number {$number}.";
        }

        $lines = ["Contract {$contract->contract_number}:"];
        $lines[] = '- Client: '.(filled($contract->client?->full_name) ? $contract->client->full_name : 'Unknown');
        $lines[] = '- Status: '.$contract->status.(filled($contract->term_status) ? ' (term: '.$contract->term_status.')' : '');
        $lines[] = '- Total: '.self::money($contract->total_amount)
            .'; Paid: '.self::money($contract->amount_paid)
            .'; Balance: '.self::money($contract->balance_remaining);

        if ((float) $contract->additional_fees_total > 0) {
            $lines[] = '- Additional fees: '.self::money($contract->additional_fees_total);
        }

        $lines[] = '- Full details: [View contract](/cemetery-admin/contracts)';

        return implode("\n", $lines);
    }

    /**
     * List deceased names (capped) for Cemetery Admin/super_admin, with a link to the
     * full Deceased records report.
     */
    private static function deceasedListResult(): string
    {
        $total = \App\Models\DeceasedRecord::count();

        $names = \App\Models\DeceasedRecord::query()
            ->orderBy('last_name')
            ->limit(20)
            ->get()
            ->map(static fn (\App\Models\DeceasedRecord $record): string => $record->full_name ?: 'Unknown')
            ->filter()
            ->values();

        $lines = ['Deceased records: '.$total.' total.'];

        if ($names->isEmpty()) {
            $lines[] = '- No deceased records found.';
        } else {
            $lines[] = '- First '.min($names->count(), 20).': '.$names->implode(', ').'.';
        }

        $lines[] = '- Full list: [Deceased records](/cemetery-admin/reports)';

        return implode("\n", $lines);
    }

    /**
     * The record block for one lot. `$restricted` is true for roles that
     * may see geometry and status but no money and no contract data.
     */
    private static function lotResult(string $lot, bool $restricted): string
    {
        $plot = Plot::query()
            ->whereRaw('UPPER(plot_number) = ?', [$lot])
            ->first();

        if ($plot === null) {
            return "No lot found with plot number {$lot}.";
        }

        $lines = ["Lot {$plot->plot_number}:"];
        $lines[] = '- Section: '.($plot->section ?: '—').(filled($plot->block?->label) ? ' (Block '.$plot->block->label.')' : '');
        $lines[] = '- Type: '.($plot->lot_type ?: '—').(filled($plot->lot_view) ? ' (view '.$plot->lot_view.')' : '');

        $status = '- Status: '.$plot->computed_status;

        if ((int) $plot->capacity > 0) {
            $status .= ' — '.$plot->occupant_count.' of '.(int) $plot->capacity.' slots occupied';
        }

        $lines[] = $status;

        if ($plot->lat !== null && $plot->lng !== null) {
            $lines[] = '- Location: '.sprintf('%.6f, %.6f', (float) $plot->lat, (float) $plot->lng);
        }

        $width = $plot->actual_width_m ?? $plot->width;
        $length = $plot->actual_length_m ?? $plot->height;

        if ($width !== null && $length !== null) {
            $lines[] = '- Size: '.sprintf('%.2f m x %.2f m', (float) $width, (float) $length);
        }

        if ($plot->actual_area_sqm !== null) {
            $lines[] = '- Area: '.sprintf('%.2f sqm', (float) $plot->actual_area_sqm);
        }

        if ($restricted) {
            $lines[] = '- Full details: [View on map](/map)';
            return implode("\n", $lines);
        }

        if ($plot->price !== null) {
            $lines[] = '- Price: '.self::money($plot->price);
        }

        if ((float) $plot->ordinance_price > 0) {
            $lines[] = '- Ordinance price: '.self::money($plot->ordinance_price);
        }

        $occupants = $plot->occupyingContracts()->with('client')->limit(3)->get();
        $lines[] = $occupants->isEmpty()
            ? '- Occupying contracts: none'
            : '- Occupying contracts: '.$occupants->map(static fn (Contract $contract): string => sprintf(
                '%s (%s, %s, balance %s)',
                $contract->contract_number,
                $contract->status,
                filled($contract->client?->full_name) ? $contract->client->full_name : 'no client on record',
                self::money($contract->balance_remaining)
            ))->implode('; ');

        $lines[] = '- Full details: [View on map](/map)';

        return implode("\n", $lines);
    }

    /** Peso amounts in one format everywhere: PHP 15,250.00. */
    private static function money(float|string|null $amount): string
    {
        return 'PHP '.number_format((float) $amount, 2, '.', ',');
    }
}
