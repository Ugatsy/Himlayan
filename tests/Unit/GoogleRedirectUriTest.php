<?php

namespace Tests\Unit;

use App\Support\GoogleRedirectUri;
use PHPUnit\Framework\TestCase;

class GoogleRedirectUriTest extends TestCase
{
    public function test_it_collapses_the_double_slash_from_a_trailing_slash_app_url(): void
    {
        // APP_URL=http://127.0.0.1:8000/ + "/auth/google/callback"
        self::assertSame(
            'http://127.0.0.1:8000/auth/google/callback',
            GoogleRedirectUri::normalize('http://127.0.0.1:8000//auth/google/callback')
        );
    }

    public function test_it_collapses_repeated_slashes_anywhere_in_the_path(): void
    {
        self::assertSame(
            'https://example.test/auth/google/callback',
            GoogleRedirectUri::normalize('https://example.test///auth//google////callback')
        );
    }

    public function test_it_preserves_a_meaningful_trailing_slash(): void
    {
        self::assertSame(
            'https://example.test/auth/google/callback/',
            GoogleRedirectUri::normalize('https://example.test/auth/google/callback//')
        );
    }

    public function test_it_leaves_an_already_clean_url_untouched(): void
    {
        self::assertSame(
            'https://himlayan-cemetery-management.onrender.com/auth/google/callback',
            GoogleRedirectUri::normalize('https://himlayan-cemetery-management.onrender.com/auth/google/callback')
        );
    }

    public function test_it_preserves_the_port_query_and_fragment(): void
    {
        self::assertSame(
            'http://localhost:8000/auth/google/callback?a=1#frag',
            GoogleRedirectUri::normalize('http://localhost:8000//auth/google/callback?a=1#frag')
        );
    }

    public function test_it_trims_surrounding_whitespace(): void
    {
        self::assertSame(
            'https://example.test/auth/google/callback',
            GoogleRedirectUri::normalize("  https://example.test/auth/google/callback\n")
        );
    }

    public function test_it_leaves_relative_and_unparseable_values_alone(): void
    {
        self::assertSame('/auth/google/callback', GoogleRedirectUri::normalize('/auth/google/callback'));
        self::assertSame('/auth//google/callback', GoogleRedirectUri::normalize('/auth//google/callback'));
        self::assertSame('', GoogleRedirectUri::normalize(null));
        self::assertSame('', GoogleRedirectUri::normalize('   '));
    }

    public function test_it_joins_a_base_and_path_without_doubling_slashes(): void
    {
        self::assertSame(
            'http://127.0.0.1:8000/auth/google/link/callback',
            GoogleRedirectUri::join('http://127.0.0.1:8000/', '/auth/google/link/callback')
        );

        self::assertSame(
            'https://example.test/auth/google/link/callback',
            GoogleRedirectUri::join('https://example.test', 'auth/google/link/callback')
        );
    }
}
