<?php

namespace App\Support;

class ApartmentPlotNumber
{
    /** Keep the editable stack section after the numeric lot number. */
    public static function withSection(string $number, string $section, ?string $previousSection = null): string
    {
        $number = trim($number);
        $section = mb_strtoupper(trim($section));
        if ($previousSection !== null && trim($previousSection) !== '') {
            $number = preg_replace('/(?<=\d)'.preg_quote(trim($previousSection), '/').'$/iu', '', $number);
        }

        $number = preg_replace('/(?<=\d)'.preg_quote($section, '/').'$/iu', '', $number);

        return preg_match('/\d$/', $number) ? $number.$section : $number;
    }
}
