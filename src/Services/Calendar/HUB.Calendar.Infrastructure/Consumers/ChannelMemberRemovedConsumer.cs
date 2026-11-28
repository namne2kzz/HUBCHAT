using HUB.Calendar.Application.Common.Interfaces;
using HUB.Shared.Contracts.Events;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Infrastructure.Consumers;

/// <summary>Removes the local membership row on <see cref="ChannelMemberRemoved"/>.</summary>
/// <param name="db">Calendar persistence context.</param>
public sealed class ChannelMemberRemovedConsumer(ICalendarDbContext db) : IConsumer<ChannelMemberRemoved>
{
    /// <summary>Deletes the membership row; a missing row is already the desired state.</summary>
    /// <param name="context">The consume context carrying the event.</param>
    /// <returns>A task that completes when the row is gone.</returns>
    /// <remarks>
    /// Someone removed from a channel stops seeing its events and stops getting its reminders from the
    /// next scan on — the scanner resolves recipients at send time, not when the event was created.
    /// </remarks>
    public async Task Consume(ConsumeContext<ChannelMemberRemoved> context)
    {
        var e = context.Message;
        var ct = context.CancellationToken;

        var row = await db.ChannelMembers
            .FirstOrDefaultAsync(m => m.ChannelId == e.ChannelId && m.UserId == e.UserId, ct);
        if (row is null) return;

        db.ChannelMembers.Remove(row);
        await db.SaveChangesAsync(ct);
    }
}
