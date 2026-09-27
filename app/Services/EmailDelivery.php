<?php

namespace App\Services;

use App\Models\EmailLog;
use Illuminate\Database\Eloquent\Model;

/**
 * Single entry point for every immediate (non-queued) Mailable send.
 *
 * Wraps the transport call so callers get a durable email_logs row (sent or
 * failed, with a safe error category) plus the framework's exception report —
 * and a simple "did it go out?" answer they can turn into an HTTP response.
 * The one rule: never tell the user an email went out when it did not.
 *
 * Logging itself is failure-safe: if the email_logs insert cannot happen
 * (e.g. the migration has not run on this database), the error is reported
 * and an unsaved fallback row is returned so the caller's contract — and the
 * HTTP response — is unaffected.
 */
class EmailDelivery
{
    /**
     * @param  \Closure(): void  $send  performs the actual Mail::to(...)->send(...)
     * @return EmailLog the recorded attempt (check ->hasFailed() / ->status)
     */
    public static function send(
        string $emailType,
        string $recipient,
        string $subject,
        \Closure $send,
        ?Model $related = null,
    ): EmailLog {
        try {
            $send();
        } catch (\Throwable $e) {
            report($e);

            return self::record(
                EmailLog::STATUS_FAILED,
                $emailType,
                $recipient,
                $subject,
                $related,
                $e,
            );
        }

        return self::record(EmailLog::STATUS_SENT, $emailType, $recipient, $subject, $related);
    }

    private static function record(
        string $status,
        string $emailType,
        string $recipient,
        string $subject,
        ?Model $related = null,
        ?\Throwable $error = null,
    ): EmailLog {
        try {
            return $status === EmailLog::STATUS_FAILED
                ? EmailLog::failed($emailType, $recipient, $subject, $related, $error)
                : EmailLog::sent($emailType, $recipient, $subject, $related);
        } catch (\Throwable $logError) {
            report($logError);

            return new EmailLog([
                'recipient' => $recipient,
                'email_type' => $emailType,
                'subject' => $subject,
                'status' => $status,
                'error_code' => $error !== null ? EmailLog::classify($error) : null,
                'error_message' => $error !== null ? EmailLog::scrub($error->getMessage()) : null,
            ]);
        }
    }
}
