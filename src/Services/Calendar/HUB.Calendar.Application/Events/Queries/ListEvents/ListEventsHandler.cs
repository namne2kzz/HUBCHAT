using HUB.Calendar.Application.Common.Exceptions;
using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Application.Events.DTOs;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Application.Events.Queries.ListEvents;

/// <summary>Handles <see cref="ListEventsQuery"/>.</summary>
/// <param name="db">Calendar persistence context.</param>
/// <param name="channels">Channel membership lookup.</param>
public sealed class ListEventsHandler(ICalendarDbContext db, IChannelAccess channels)
    : IRequestHandler<ListEventsQuery, IReadOnlyList<CalendarEventDto>>
{
    /// <summary>Returns every visible event overlapping the range, earliest first.</summary>
    /// <param name="request">The query.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>The matching events.</returns>
    /// <remarks>
    /// Overlap, not containment: an event that starts before the range and ends inside it still belongs on
    /// the grid. Visibility is the caller's own events plus those of every channel they are in — the channel
    /// id list comes from the local membership projection, so this stays a single round trip.
    /// </remarks>
    public async Task<IReadOnlyList<CalendarEventDto>> Handle(ListEventsQuery request, CancellationToken ct)
    {
        var query = db.Events.AsNoTracking()
            .Where(e => e.WorkspaceId == request.WorkspaceId
                        && e.StartsAtUtc < request.ToUtc
                        && e.EndsAtUtc > request.FromUtc);

        if (request.ChannelId is { } channelId)
        {
            if (!await channels.IsMemberAsync(channelId, request.UserId, ct))
                throw new ForbiddenException("You are not a member of that channel.");

            query = query.Where(e => e.ChannelId == channelId);
        }
        else
        {
            var myChannels = await db.ChannelMembers.AsNoTracking()
                .Where(m => m.UserId == request.UserId)
                .Select(m => m.ChannelId)
                .ToListAsync(ct);

            query = query.Where(e =>
                (e.ChannelId == null && e.OwnerId == request.UserId) ||
                (e.ChannelId != null && myChannels.Contains(e.ChannelId.Value)));
        }

        var events = await query
            .OrderBy(e => e.StartsAtUtc)
            .Select(e => new CalendarEventDto(
                e.Id, e.WorkspaceId, e.ChannelId, e.OwnerId, e.Title, e.Notes,
                e.StartsAtUtc, e.EndsAtUtc, e.IsAllDay, e.Color, e.ReminderMinutesBefore,
                e.OwnerId == request.UserId))
            .ToListAsync(ct);

        return events;
    }
}
