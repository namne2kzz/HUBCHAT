using HUB.Calendar.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Application.Common.Interfaces;

/// <summary>Persistence abstraction for the calendar service.</summary>
public interface ICalendarDbContext
{
    /// <summary>Calendar events table.</summary>
    DbSet<CalendarEvent> Events { get; }

    /// <summary>Local projection of chat channel membership (see <see cref="ChannelMember"/>).</summary>
    DbSet<ChannelMember> ChannelMembers { get; }

    /// <summary>Persists pending changes.</summary>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>Number of rows written.</returns>
    Task<int> SaveChangesAsync(CancellationToken ct);
}
