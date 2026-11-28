using HUB.Calendar.Domain.Entities;

namespace HUB.Calendar.Application.Events.DTOs;

/// <summary>Maps <see cref="CalendarEvent"/> to its DTO.</summary>
public static class CalendarEventMapping
{
    /// <summary>Projects an event for a given viewer.</summary>
    /// <param name="e">The event.</param>
    /// <param name="viewerId">The user the DTO is for — decides <c>CanEdit</c>.</param>
    /// <returns>The DTO.</returns>
    public static CalendarEventDto ToDto(this CalendarEvent e, Guid viewerId) => new(
        e.Id, e.WorkspaceId, e.ChannelId, e.OwnerId, e.Title, e.Notes,
        e.StartsAtUtc, e.EndsAtUtc, e.IsAllDay, e.Color, e.ReminderMinutesBefore,
        CanEdit: e.IsOwnedBy(viewerId));
}
