<?php

namespace Tests\Unit;

use App\Support\Money;
use PHPUnit\Framework\TestCase;

class MoneyTest extends TestCase
{
    public function test_format_prefixes_the_peso_sign(): void
    {
        $this->assertSame('₱4,500.00', Money::format(4500));
        $this->assertSame('₱0.00', Money::format(0));
    }

    public function test_format_never_falls_back_to_the_ascii_p(): void
    {
        // The printed contracts used "P 2,000.00" while the UI used "₱". Money is
        // one currency, so every rendered amount carries the peso sign.
        foreach ([0, 1, 2000, 4500.5, 1234567.891] as $amount) {
            $this->assertStringStartsWith(Money::SYMBOL, Money::format($amount));
            $this->assertStringNotContainsString('P', Money::format($amount));
        }
    }

    public function test_format_groups_thousands_and_rounds_to_cents(): void
    {
        $this->assertSame('₱1,234,567.89', Money::format(1234567.891));
        $this->assertSame('₱1,000,000.00', Money::format(1000000));
    }

    public function test_format_accepts_numeric_strings(): void
    {
        $this->assertSame('₱4,500.00', Money::format('4500'));
        $this->assertSame('₱4,500.00', Money::format('4500.00'));
    }

    public function test_format_supports_whole_peso_call_sites(): void
    {
        $this->assertSame('₱35,000', Money::format(35000, 0));
        $this->assertSame('₱4,501', Money::format(4500.6, 0));
    }

    public function test_format_keeps_a_zero_total_distinct_from_an_absent_one(): void
    {
        $this->assertSame('₱0.00', Money::format(0));
        $this->assertSame('', Money::format(null));
        $this->assertSame('', Money::format(''));
        $this->assertSame('', Money::format('not a number'));
    }

    public function test_format_unknown_dashes_rather_than_claiming_zero(): void
    {
        // A contract imported without pricing has an unknown total, not a free
        // one. Never present that as ₱0.00.
        $this->assertSame(Money::UNKNOWN, Money::formatUnknown(null));
        $this->assertSame(Money::UNKNOWN, Money::formatUnknown(''));
        $this->assertSame('₱0.00', Money::formatUnknown(0));
        $this->assertSame('₱4,500.00', Money::formatUnknown(4500));
    }

    public function test_plain_omits_the_symbol_for_unit_carrying_columns(): void
    {
        $this->assertSame('4,500.00', Money::plain(4500));
        $this->assertSame('', Money::plain(null));
    }

    public function test_rate_trims_the_trailing_zeroes_for_ordinance_rates(): void
    {
        $this->assertSame('₱20', Money::rate(20));
        $this->assertSame('₱2,000', Money::rate(2000));
        $this->assertSame('₱2,050.50', Money::rate(2050.5));
        $this->assertSame('', Money::rate(null));
    }

    public function test_negative_amounts_keep_the_sign_outside_the_peso_sign(): void
    {
        $this->assertSame('-₱1,000.00', Money::format(-1000));
    }
}