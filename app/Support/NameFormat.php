<?php

namespace App\Support;

class NameFormat
{
    /**
     * Display form of a middle name: first letter only, uppercased, with a
     * trailing period ("Maria" → "M."). Full middle names are stored on the
     * middle_* columns; only the initial is ever composed into display names.
     */
    public static function middle(?string $value): string
    {
        $value = trim((string) $value, ". \t\n\r\0\x0B");
        if ($value === '') {
            return '';
        }

        return mb_strtoupper(mb_substr($value, 0, 1)).'.';
    }
}
