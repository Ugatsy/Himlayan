<?php

namespace App\Support;

use App\Http\Controllers\Api\SettingsController;
use Illuminate\Notifications\Messages\MailMessage;

/**
 * The one sign-off every client-facing notification email ends with, so the
 * office is named the same way everywhere (it matches MAIL_FROM_NAME) and the
 * client gets the address / contact / hours an administrator configured.
 * Replaces the framework's default "Regards, {APP_NAME}".
 */
final class OfficeSignature
{
    public const OFFICE_NAME = 'Himlayan Cemetery Management Office';

    /** @return array<int, string> configured office details, blanks omitted */
    public static function contactLines(): array
    {
        $settings = SettingsController::publicSettings();

        return array_values(array_filter([
            $settings['cemetery_name'] ?? '',
            $settings['address'] ?? '',
            filled($settings['office_contact'] ?? '') ? 'Contact: '.$settings['office_contact'] : '',
            filled($settings['visiting_hours'] ?? '') ? 'Office hours: '.$settings['visiting_hours'] : '',
        ], fn (string $line): bool => trim($line) !== ''));
    }

    public static function apply(MailMessage $mail): MailMessage
    {
        // Two trailing spaces = a Markdown line break in the mail template.
        return $mail->salutation(implode("  \n", ['Respectfully,', self::OFFICE_NAME, ...self::contactLines()]));
    }
}
