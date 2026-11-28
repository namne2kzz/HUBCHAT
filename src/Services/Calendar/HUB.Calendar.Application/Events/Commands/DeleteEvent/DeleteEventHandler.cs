using HUB.Calendar.Application.Common.Exceptions;
using HUB.Calendar.Application.Common.Interfaces;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Application.Events.Commands.DeleteEvent;

/// <summary>Handles <see cref="DeleteEventCommand"/>.</summary>
/// <param name="db">Calendar persistence context.</param>
public sealed class DeleteEventHandler(ICalendarDbContext db) : IRequestHandler<DeleteEventCommand>
{
    /// <summary>Deletes the event if the caller owns it; deleting an already-gone event is a no-op.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>A task that completes when the row is removed.</returns>
    public async Task Handle(DeleteEventCommand request, CancellationToken ct)
    {
        var e = await db.Events.FirstOrDefaultAsync(x => x.Id == request.Id, ct);
        if (e is null) return; // idempotent: a repeated delete (double click, retry) is a success

        if (!e.IsOwnedBy(request.UserId)) throw new ForbiddenException("You cannot delete this event.");

        db.Events.Remove(e);
        await db.SaveChangesAsync(ct);
    }
}
