<?php

namespace App\Services;

use RuntimeException;

/** A renewal the server refuses, with the fresh quote the UI should show. */
class RenewalRejected extends RuntimeException
{
    /** @param array<string, mixed> $quote */
    public function __construct(string $message, public readonly string $reason, public readonly int $status, public readonly array $quote)
    {
        parent::__construct($message);
    }
}
