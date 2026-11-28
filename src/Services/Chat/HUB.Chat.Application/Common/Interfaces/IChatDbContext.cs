using HUB.Chat.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace HUB.Chat.Application.Common.Interfaces;

/// <summary>Abstraction over the chat persistence context used by application handlers.</summary>
public interface IChatDbContext
{
    /// <summary>Channels with their members.</summary>
    DbSet<Channel> Channels { get; }

    /// <summary>Messages with their reactions.</summary>
    DbSet<Message> Messages { get; }

    /// <summary>
    /// Narrows a message query to those whose body matches <paramref name="term"/>, newest-relevant first.
    /// </summary>
    /// <param name="messages">Query to narrow (already filtered by channel/author/date as needed).</param>
    /// <param name="term">Raw user search text; never blank.</param>
    /// <returns>The query with a full-text predicate applied, ordered by relevance then recency.</returns>
    /// <remarks>
    /// Lives on the context because the implementation is provider-specific: PostgreSQL uses
    /// <c>websearch_to_tsquery</c> against a GIN expression index, which needs the Npgsql package that
    /// the Application layer deliberately does not reference. The SQLite test double falls back to a
    /// case-insensitive substring match, so handler logic can still be unit-tested.
    /// </remarks>
    IQueryable<Message> SearchByBody(IQueryable<Message> messages, string term);

    /// <summary>Persists pending changes.</summary>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>Number of state entries written.</returns>
    Task<int> SaveChangesAsync(CancellationToken ct);

    /// <summary>
    /// Stops tracking every pending change (including outbox rows) so a later save does not retry them.
    /// Use after a failed save — e.g. a lost find-or-create race — before re-reading and saving again.
    /// </summary>
    void DiscardChanges();
}
