using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Domain.Entities;
using HUB.Shared.Contracts.Events;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Infrastructure.Consumers;

/// <summary>Mirrors <see cref="ChannelMemberAdded"/> into the local membership projection.</summary>
/// <param name="db">Calendar persistence context.</param>
public sealed class ChannelMemberAddedConsumer(ICalendarDbContext db) : IConsumer<ChannelMemberAdded>
{
    /// <summary>Adds the membership row, ignoring a repeat of one already stored.</summary>
    /// <param name="context">The consume context carrying the event.</param>
    /// <returns>A task that completes when the row is stored.</returns>
    /// <remarks>
    /// Idempotent by lookup as well as by the composite primary key: redelivery of the same event is
    /// stopped by the endpoint inbox, but a second event describing the same membership would otherwise
    /// fail the insert and keep retrying forever.
    /// </remarks>
    public async Task Consume(ConsumeContext<ChannelMemberAdded> context)
    {
        var e = context.Message;
        var ct = context.CancellationToken;

        var exists = await db.ChannelMembers.AsNoTracking()
            .AnyAsync(m => m.ChannelId == e.ChannelId && m.UserId == e.UserId, ct);
        if (exists) return;

        db.ChannelMembers.Add(ChannelMember.Create(e.ChannelId, e.UserId));
        await db.SaveChangesAsync(ct);
    }
}
