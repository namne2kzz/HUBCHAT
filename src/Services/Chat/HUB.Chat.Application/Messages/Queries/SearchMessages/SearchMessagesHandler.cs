using HUB.Chat.Application.Channels.Authorization;
using HUB.Chat.Application.Common.Interfaces;
using HUB.Chat.Application.Messages.DTOs;
using HUB.Chat.Domain.Entities;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Chat.Application.Messages.Queries.SearchMessages;

/// <summary>Handles <see cref="SearchMessagesQuery"/>: full-history text search within one channel.</summary>
/// <param name="db">Chat persistence context.</param>
public sealed class SearchMessagesHandler(IChatDbContext db) : IRequestHandler<SearchMessagesQuery, IReadOnlyList<MessageDto>>
{
    /// <summary>Returns matching non-deleted messages, after checking read access.</summary>
    /// <param name="request">The query.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>
    /// Matching messages — most relevant first when a term was given, newest first when only filters
    /// were; empty when neither was supplied.
    /// </returns>
    public async Task<IReadOnlyList<MessageDto>> Handle(SearchMessagesQuery request, CancellationToken ct)
    {
        var term = request.Term.Trim();
        var hasFilter = request.FromUserId is not null || request.HasFile is not null
                     || request.After is not null || request.Before is not null;
        // A blank term is a real search once a filter narrows it ("everything from Dev User with a
        // file"); without either there is nothing to ask for.
        if (term.Length == 0 && !hasFilter) return [];

        await ChannelReadAccess.EnsureCanReadAsync(db, request.ChannelId, request.ActingUserId, ct);

        var limit = Math.Clamp(request.Limit, 1, 50);

        var query = db.Messages.AsNoTracking()
            .Include(m => m.Reactions)
            .Include(m => m.Attachments)
            .Where(m => m.ChannelId == request.ChannelId && m.DeletedAt == null);

        if (request.FromUserId is { } authorId) query = query.Where(m => m.AuthorId == authorId);
        if (request.HasFile is { } hasFile)
            query = hasFile ? query.Where(m => m.Attachments.Any()) : query.Where(m => !m.Attachments.Any());
        if (request.After is { } after)   query = query.Where(m => m.CreatedAt >= after);
        if (request.Before is { } before) query = query.Where(m => m.CreatedAt < before);

        // Filters first, then the text predicate: SearchByBody also applies the ordering, so anything
        // added after it would be appended to the sort rather than narrowing it.
        IQueryable<Message> ordered = term.Length > 0
            ? db.SearchByBody(query, term)
            : query.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id);

        var messages = await ordered
            .Take(limit)
            .ToListAsync(ct);

        return [.. messages.Select(m => m.ToDto())];
    }
}
