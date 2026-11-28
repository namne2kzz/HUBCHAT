using HUB.Calendar.Application.Common.Exceptions;
using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Application.Events.DTOs;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Application.Events.Commands.UpdateEvent;

/// <summary>Handles <see cref="UpdateEventCommand"/>.</summary>
/// <param name="db">Calendar persistence context.</param>
public sealed class UpdateEventHandler(ICalendarDbContext db) : IRequestHandler<UpdateEventCommand, CalendarEventDto>
{
    /// <summary>Applies the change if the caller owns the event.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>The updated event.</returns>
    /// <remarks>Only the owner may edit, including for a channel event — channel members get read access, not write.</remarks>
    public async Task<CalendarEventDto> Handle(UpdateEventCommand request, CancellationToken ct)
    {
        var e = await db.Events.FirstOrDefaultAsync(x => x.Id == request.Id, ct)
                ?? throw new NotFoundException();

        if (!e.IsOwnedBy(request.UserId)) throw new ForbiddenException();

        e.Update(request.Title, request.Notes, request.StartsAtUtc, request.EndsAtUtc,
            request.IsAllDay, request.Color, request.ReminderMinutesBefore);

        await db.SaveChangesAsync(ct);
        return e.ToDto(request.UserId);
    }
}
