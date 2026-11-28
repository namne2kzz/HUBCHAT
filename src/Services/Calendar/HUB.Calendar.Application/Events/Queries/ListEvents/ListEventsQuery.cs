using HUB.Calendar.Application.Events.DTOs;
using MediatR;

namespace HUB.Calendar.Application.Events.Queries.ListEvents;

/// <summary>Lists the events visible to a user that overlap a date range.</summary>
/// <param name="WorkspaceId">Workspace to list within.</param>
/// <param name="FromUtc">Range start, inclusive.</param>
/// <param name="ToUtc">Range end, exclusive.</param>
/// <param name="ChannelId">When set, only that channel's events; otherwise everything the user can see.</param>
/// <param name="UserId">The authenticated caller.</param>
public sealed record ListEventsQuery(
    Guid WorkspaceId,
    DateTime FromUtc,
    DateTime ToUtc,
    Guid? ChannelId,
    Guid UserId) : IRequest<IReadOnlyList<CalendarEventDto>>;
