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
 *   - rcc / super_admin: full contract and lot records (client, status,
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
        $canSeeRecords = in_array((string) $user?->role, [User::ROLE_RCC, User::ROLE_SUPER_ADMIN], true);
        $contractNumbers = self::contractNumbers($message);
        $lotNames = self::lotNames($message);
        $asksFinancially = self::asksForFinancialData($message);

        if ($contractNumbers === [] && $lotNames === [] && ! $asksFinancially) {
            return null;
        }

        $lines = [];

        if (! $canSeeRecords && ($contractNumbers !== [] || $asksFinancially)) {
            $lines[] = $user?->role === User::ROLE_ENGINEER
                ? self::ACCESS_DENIED
                : 'Access Denied. This account cannot view contract or financial data.';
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

        if ($lines === []) {
            // rcc/super_admin asking about money without naming a record:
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

        $lines[] = '- Lot: '.($contract->plot !== null
            ? $contract->plot->plot_number.(filled($contract->plot->section) ? ' (Section '.$contract->plot->section.')' : '')
            : 'Not assigned');

        $term = collect([$contract->commencement_date, $contract->expiration_date])
            ->filter()
            ->map(static fn ($date): string => $date->format('Y-m-d'))
            ->implode(' to ');

        if ($term !== '') {
            $lines[] = '- Term: '.$term;
        }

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

        return implode("\n", $lines);
    }

    /** Peso amounts in one format everywhere: PHP 15,250.00. */
    private static function money(float|string|null $amount): string
    {
        return 'PHP '.number_format((float) $amount, 2, '.', ',');
    }
}
