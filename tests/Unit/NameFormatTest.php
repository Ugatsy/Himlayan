<?php

namespace Tests\Unit;

use App\Support\NameFormat;
use PHPUnit\Framework\TestCase;

class NameFormatTest extends TestCase
{
    public function test_middle_reduces_full_name_to_initial(): void
    {
        $this->assertSame('M.', NameFormat::middle('Maria'));
        $this->assertSame('S.', NameFormat::middle('Santos'));
    }

    public function test_middle_accepts_existing_initial(): void
    {
        $this->assertSame('B.', NameFormat::middle('B'));
        $this->assertSame('B.', NameFormat::middle('B.'));
    }

    public function test_middle_returns_empty_for_blank(): void
    {
        $this->assertSame('', NameFormat::middle(null));
        $this->assertSame('', NameFormat::middle(''));
        $this->assertSame('', NameFormat::middle('   '));
        $this->assertSame('', NameFormat::middle('.'));
    }

    public function test_middle_uppercases_first_letter(): void
    {
        $this->assertSame('M.', NameFormat::middle('maria'));
    }
}
