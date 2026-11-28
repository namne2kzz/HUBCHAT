using HUB.Chat.Application.Messages.DTOs;
using MediatR;

namespace HUB.Chat.Application.Messages.Queries.SearchMessages;

/// <summary>Searches a channel's messages by body text (case-insensitive substring), with optional filters.</summary>
/// <param name="ChannelId">Channel to search.</param>
/// <param name="Term">Search text (trimmed; blank returns nothing unless a filter narrows the set).</param>
/// <param name="ActingUserId">Requesting user (must be able to read the channel).</param>
/// <param name="Limit">Max results (clamped 1..50).</param>
/// <param name="FromUserId">Only messages by this author; null for anyone.</param>
/// <param name="HasFile">True to return only messages carrying an attachment; null for either.</param>
/// <param name="After">Only messages at or after this instant (UTC); null for no lower bound.</param>
/// <param name="Before">Only messages before this instant (UTC); null for no upper bound.</param>
public sealed record SearchMessagesQuery(
    Guid ChannelId,
    string Term,
    Guid ActingUserId,
    int Limit = 30,
    Guid? FromUserId = null,
    bool? HasFile = null,
    DateTime? After = null,
    DateTime? Before = null)
    : IRequest<IReadOnlyList<MessageDto>>;
