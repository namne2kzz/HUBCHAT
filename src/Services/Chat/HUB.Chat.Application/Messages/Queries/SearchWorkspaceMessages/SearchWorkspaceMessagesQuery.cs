using HUB.Chat.Application.Messages.DTOs;
using MediatR;

namespace HUB.Chat.Application.Messages.Queries.SearchWorkspaceMessages;

/// <summary>
/// Searches message bodies across every channel the acting user is allowed to read, rather than one
/// channel at a time.
/// </summary>
/// <param name="WorkspaceId">Workspace to search within.</param>
/// <param name="Term">Search text (trimmed; blank returns nothing — unlike the per-channel search there is no filter to fall back on).</param>
/// <param name="ActingUserId">Requesting user. Results are restricted to what this user may read.</param>
/// <param name="Limit">Max results (clamped 1..50).</param>
public sealed record SearchWorkspaceMessagesQuery(
    Guid WorkspaceId,
    string Term,
    Guid ActingUserId,
    int Limit = 20)
    : IRequest<IReadOnlyList<MessageDto>>;
