using MediatR;

namespace HUB.Calendar.Application.Events.Commands.DeleteEvent;

/// <summary>Deletes an event the caller owns.</summary>
/// <param name="Id">Event id.</param>
/// <param name="UserId">The authenticated caller.</param>
public sealed record DeleteEventCommand(Guid Id, Guid UserId) : IRequest;
