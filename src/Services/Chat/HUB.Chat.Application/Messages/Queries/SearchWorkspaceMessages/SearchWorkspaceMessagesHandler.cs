using HUB.Chat.Application.Common.Interfaces;
using HUB.Chat.Application.Messages.DTOs;
using HUB.Chat.Domain.Enums;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Chat.Application.Messages.Queries.SearchWorkspaceMessages;

/// <summary>Handles <see cref="SearchWorkspaceMessagesQuery"/>: text search across readable channels.</summary>
/// <param name="db">Chat persistence context.</param>
public sealed class SearchWorkspaceMessagesHandler(IChatDbContext db)
    : IRequestHandler<SearchWorkspaceMessagesQuery, IReadOnlyList<MessageDto>>
{
    /// <summary>Returns matching messages from channels the user may read, most relevant first.</summary>
    /// <param name="request">The query.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>Matching messages; empty for a blank term.</returns>
    public async Task<IReadOnlyList<MessageDto>> Handle(SearchWorkspaceMessagesQuery request, CancellationToken ct)
    {
        var term = request.Term.Trim();
        if (term.Length == 0) return [];

        var limit = Math.Clamp(request.Limit, 1, 50);

        // Authorisation, expressed as a subquery rather than a prior fetch of channel ids: the
        // database applies it inside the same statement, so a channel the user cannot read can never
        // reach the result set — there is no window where an id list goes stale between the two.
        //
        // The predicate deliberately mirrors ChannelReadAccess.EnsureCanReadAsync: a public channel is
        // readable by anyone in the workspace, anything else (Private, Dm, GroupDm) only by a member.
        // If that rule ever changes, both must change together.
        var readable = db.Channels.AsNoTracking()
            .Where(c => c.WorkspaceId == request.WorkspaceId
                     && !c.IsArchived
                     && (c.Type == ChannelType.Public
                         || c.Members.Any(m => m.UserId == request.ActingUserId)))
            .Select(c => c.Id);

        var query = db.Messages.AsNoTracking()
            .Include(m => m.Reactions)
            .Include(m => m.Attachments)
            .Where(m => m.DeletedAt == null && readable.Contains(m.ChannelId));

        var messages = await db.SearchByBody(query, term)
            .Take(limit)
            .ToListAsync(ct);

        return [.. messages.Select(m => m.ToDto())];
    }
}
