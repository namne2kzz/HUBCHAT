using HUB.Calendar.Application.Common.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Infrastructure.Persistence;

/// <summary>Reads channel membership from the local projection kept by the chat membership consumers.</summary>
/// <param name="db">Calendar persistence context.</param>
public sealed class ChannelAccess(ICalendarDbContext db) : IChannelAccess
{
    /// <inheritdoc />
    public Task<bool> IsMemberAsync(Guid channelId, Guid userId, CancellationToken ct) =>
        db.ChannelMembers.AsNoTracking().AnyAsync(m => m.ChannelId == channelId && m.UserId == userId, ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<Guid>> MembersAsync(Guid channelId, CancellationToken ct) =>
        await db.ChannelMembers.AsNoTracking()
            .Where(m => m.ChannelId == channelId)
            .Select(m => m.UserId)
            .ToListAsync(ct);
}
