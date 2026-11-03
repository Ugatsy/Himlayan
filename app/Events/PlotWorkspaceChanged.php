<?php

namespace App\Events;

use App\Models\Plot;
use App\Services\WorkspacePresence;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Signals that a plot row changed, so every open Engineer Workspace can
 * refetch immediately instead of waiting for the collaboration safety-net
 * poll.
 *
 * It rides the presence channel the workspace already subscribes to
 * (`engineer.cemetery.{id}`), so no second channel, subscription or auth
 * round-trip is needed: presence channels accept server broadcasts as well
 * as client whispers, and the client already holds the subscription.
 *
 * `ShouldBroadcastNow` rather than `ShouldBroadcast` is deliberate and not a
 * preference. The deployment runs no queue worker (`deploy/entrypoint.sh`
 * starts Nginx, PHP-FPM and `schedule:work` - the scheduler, not a worker),
 * so a queued event would sit in the `jobs` table forever and never reach a
 * browser.
 */
class PlotWorkspaceChanged implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public const CREATED = 'created';
    public const UPDATED = 'updated';
    public const DELETED = 'deleted';

    public function __construct(
        public string $plotId,
        public string $cemeteryId,
        /** One of the CREATED / UPDATED / DELETED constants. */
        public string $action,
    ) {
        // The saving tab already has the response and optimistic geometry.
        $this->dontBroadcastToCurrentUser();
    }

    /**
     * A plot with a null cemetery_id belongs to the built-in default
     * cemetery, which is what the map editor scopes it under on the client.
     */
    public static function forPlot(Plot $plot, string $action): self
    {
        return new self(
            (string) $plot->id,
            (string) ($plot->cemetery_id ?? WorkspacePresence::DEFAULT_CEMETERY_ID),
            $action,
        );
    }

    /** @return array<int, PresenceChannel> */
    public function broadcastOn(): array
    {
        return [new PresenceChannel('engineer.cemetery.'.$this->cemeteryId)];
    }

    /** Leading dot on the client: `opened.listen('.plot.workspace.changed', …)`. */
    public function broadcastAs(): string
    {
        return 'plot.workspace.changed';
    }

    /** @return array<string, string> */
    public function broadcastWith(): array
    {
        return [
            'plot_id' => $this->plotId,
            'cemetery_id' => $this->cemeteryId,
            'action' => $this->action,
        ];
    }
}
