using HUB.Calendar.Application.Common.Exceptions;
using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Application.Events.DTOs;
using HUB.Calendar.Domain.Entities;
using MediatR;

namespace HUB.Calendar.Application.Events.Commands.CreateEvent;

/// <summary>Handles <see cref="CreateEventCommand"/>.</summary>
/// <param name="db">Calendar persistence context.</param>
/// <param name="channels">Channel membership lookup.</param>
public sealed class CreateEventHandler(ICalendarDbContext db, IChannelAccess channels)
    : IRequestHandler<CreateEventCommand, CalendarEventDto>
{
    /// <summary>Creates the event after checking the caller may post to the target channel.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>The stored event.</returns>
    /// <remarks>
    /// A channel event is visible to everyone in that channel, so creating one is only allowed for a
    /// member — otherwise any authenticated user could drop an event into a private channel's calendar.
    /// </remarks>
    public async Task<CalendarEventDto> Handle(CreateEventCommand request, CancellationToken ct)
    {
        if (request.ChannelId is { } channelId && !await channels.IsMemberAsync(channelId, request.OwnerId, ct))
            throw new ForbiddenException("You are not a member of that channel.");

        var e = CalendarEvent.Create(
            request.WorkspaceId, request.ChannelId, request.OwnerId, request.Title, request.Notes,
            request.StartsAtUtc, request.EndsAtUtc, request.IsAllDay, request.Color, request.ReminderMinutesBefore);

        db.Events.Add(e);
        await db.SaveChangesAsync(ct);

        return e.ToDto(request.OwnerId);
    }
}
