using HUB.Calendar.Application.Common.Interfaces;
using HUB.Shared.Contracts.Events;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace HUB.Calendar.Infrastructure.Reminders;

/// <summary>
/// One pass of the reminder scan: find the events whose reminder is due, claim each one, and publish
/// <see cref="EventReminderDue"/> per recipient.
/// </summary>
/// <param name="db">Calendar persistence context.</param>
/// <param name="channels">Channel membership lookup.</param>
/// <param name="events">Integration event publisher (transactional outbox).</param>
/// <param name="logger">Logger.</param>
/// <remarks>
/// Separate from the hosted service so a test can run a pass directly, without a timer or a host.
/// </remarks>
public sealed class ReminderDispatcher(
    ICalendarDbContext db,
    IChannelAccess channels,
    IIntegrationEventPublisher events,
    ILogger<ReminderDispatcher> logger)
{
    /// <summary>
    /// How late a reminder may be and still go out. Covers a normal scan gap plus a short outage; past
    /// this, the event has moved on and the notification would only confuse.
    /// </summary>
    public static readonly TimeSpan MaxLateness = TimeSpan.FromMinutes(10);

    /// <summary>Runs one scan pass.</summary>
    /// <param name="nowUtc">The instant to treat as "now".</param>
    /// <param name="batchSize">Most events to handle in this pass.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>How many reminders were published.</returns>
    /// <remarks>
    /// <para>
    /// Claim-then-publish: <c>MarkReminderSent</c> returns true only to the first caller, and the stamp it
    /// writes commits in the same transaction as the outbox rows. So a crash mid-pass either rolls both
    /// back (the next pass retries) or commits both (nobody is reminded twice). Two instances racing on the
    /// same event resolve the same way — one of the two transactions loses.
    /// </para>
    /// <para>
    /// A reminder that came due more than <see cref="MaxLateness"/> ago is skipped rather than sent: if the
    /// service was down over the reminder window, announcing a meeting that started an hour back is noise.
    /// It is still claimed, so the scan does not keep re-reading it. The cutoff is measured from
    /// <c>ReminderDueAtUtc</c>, not the event start — a "at the start time" reminder falls due exactly at
    /// the start, so a start-based cutoff would drop it on every pass.
    /// </para>
    /// </remarks>
    public async Task<int> RunOnceAsync(DateTime nowUtc, int batchSize, CancellationToken ct)
    {
        var due = await db.Events
            .Where(e => e.ReminderDueAtUtc != null
                        && e.ReminderSentAtUtc == null
                        && e.ReminderDueAtUtc <= nowUtc)
            .OrderBy(e => e.ReminderDueAtUtc)
            .Take(batchSize)
            .ToListAsync(ct);

        if (due.Count == 0) return 0;

        var published = 0;

        foreach (var e in due)
        {
            if (!e.MarkReminderSent()) continue;

            // Lateness is measured from when the reminder came due, not from the event start: a
            // "remind me at the start time" reminder is due exactly at the start, so comparing against
            // the start would discard it every single time (it is never < now when it falls due).
            var lateBy = nowUtc - (e.ReminderDueAtUtc ?? e.StartsAtUtc);
            if (lateBy > MaxLateness)
            {
                logger.LogInformation(
                    "Skipping reminder for event {EventId}: it came due at {DueAtUtc}, {LateMinutes:F0} minute(s) ago.",
                    e.Id, e.ReminderDueAtUtc, lateBy.TotalMinutes);
                continue;
            }

            var recipients = await RecipientsAsync(e.ChannelId, e.OwnerId, ct);

            if (recipients.Count == 0)
            {
                // Only reachable when a channel's membership has not been mirrored here (events predating
                // this service, or a projection gap). Logged as a warning because it means a reminder a
                // user asked for is being dropped, not merely skipped.
                logger.LogWarning(
                    "Event {EventId} reminder has no recipients (channel {ChannelId} has no mirrored members).",
                    e.Id, e.ChannelId);
                continue;
            }

            foreach (var userId in recipients)
            {
                await events.PublishAsync(
                    new EventReminderDue(userId, e.Id, e.ChannelId, e.Title, e.StartsAtUtc), ct);
                published++;
            }
        }

        // Stamps and outbox rows commit together — see the remarks above.
        await db.SaveChangesAsync(ct);

        if (published > 0)
            logger.LogInformation("Published {Count} event reminder(s) for {EventCount} event(s).", published, due.Count);

        return published;
    }

    /// <summary>Resolves who gets told about an event: its channel's members, or just the owner.</summary>
    /// <remarks>
    /// The owner is included for a channel event even if the membership mirror has not caught up — they
    /// asked for the reminder, so they get it regardless of the projection's state.
    /// </remarks>
    private async Task<IReadOnlyList<Guid>> RecipientsAsync(Guid? channelId, Guid ownerId, CancellationToken ct)
    {
        if (channelId is not { } id) return [ownerId];

        var members = await channels.MembersAsync(id, ct);
        return members.Contains(ownerId) ? members : [.. members, ownerId];
    }
}
