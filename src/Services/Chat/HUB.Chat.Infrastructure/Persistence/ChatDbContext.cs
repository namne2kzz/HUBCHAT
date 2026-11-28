using HUB.Chat.Application.Common.Exceptions;
using HUB.Chat.Application.Common.Interfaces;
using HUB.Chat.Domain.Common;
using HUB.Chat.Domain.Entities;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Npgsql;

namespace HUB.Chat.Infrastructure.Persistence;

/// <summary>EF Core context for the chat bounded context (database <c>hub_chat</c>). Hosts the MassTransit outbox tables.</summary>
/// <param name="options">Context options.</param>
public sealed class ChatDbContext(DbContextOptions<ChatDbContext> options) : DbContext(options), IChatDbContext
{
    /// <inheritdoc />
    public DbSet<Channel> Channels => Set<Channel>();

    /// <inheritdoc />
    public DbSet<Message> Messages => Set<Message>();

    /// <inheritdoc />
    public void DiscardChanges() => ChangeTracker.Clear();

    /// <inheritdoc />
    /// <remarks>
    /// <c>websearch_to_tsquery</c> rather than <c>plainto_tsquery</c>: it is the one that reads the way
    /// a search box looks, understanding <c>"quoted phrases"</c>, <c>or</c> and <c>-excluded</c> without
    /// throwing on syntax a user typed by accident.
    ///
    /// The <c>to_tsvector('simple', "Body")</c> expression must match the migration's GIN index exactly,
    /// or PostgreSQL will silently fall back to a sequential scan — which is the thing this replaces.
    ///
    /// The SQLite branch exists because <see cref="ChatDbContext"/> is the *real* context in unit tests
    /// (see <c>ChatDbContextFactory</c>), and Npgsql's FTS functions have no SQLite translation. It is a
    /// substring match: good enough to exercise handler logic, and never used in production. Relevance
    /// ranking is PostgreSQL-only, so the fallback orders by recency alone.
    /// </remarks>
    public IQueryable<Message> SearchByBody(IQueryable<Message> messages, string term)
    {
        if (!Database.IsNpgsql())
        {
            // Escape LIKE's own wildcards so "100%" searches for that text rather than "100 then
            // anything" — the production path has no such hazard, since websearch_to_tsquery parses
            // the term into lexemes instead of a pattern.
            var pattern = "%" + term.ToLower().Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%";
            return messages
                .Where(m => EF.Functions.Like(m.Body.ToLower(), pattern, "\\"))
                .OrderByDescending(m => m.CreatedAt)
                .ThenByDescending(m => m.Id);
        }

        return messages
            .Where(m => EF.Functions.ToTsVector("simple", m.Body)
                          .Matches(EF.Functions.WebSearchToTsQuery("simple", term)))
            .OrderByDescending(m => EF.Functions.ToTsVector("simple", m.Body)
                                      .Rank(EF.Functions.WebSearchToTsQuery("simple", term)))
            .ThenByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id);
    }

    /// <summary>Saves changes, translating a PostgreSQL unique violation into <see cref="UniqueConstraintViolationException"/>.</summary>
    /// <param name="acceptAllChangesOnSuccess">Whether to accept tracked changes after a successful save.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>Number of state entries written.</returns>
    /// <remarks>
    /// Overrides the core overload, so <c>SaveChangesAsync(ct)</c> is covered too. Other providers (SQLite in
    /// unit tests) pass their exception through unchanged — race paths are covered by the PostgreSQL
    /// integration tests.
    /// </remarks>
    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        try
        {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg)
        {
            throw new UniqueConstraintViolationException(pg.ConstraintName, ex);
        }
    }

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(ChatDbContext).Assembly);

        // Domain ids are client-assigned (Entity base sets a Guid). Tell EF so that adding a child
        // (reaction/attachment/member) to an already-tracked aggregate is INSERTed, not UPDATEd —
        // otherwise the non-default store-generated key makes EF emit an UPDATE affecting 0 rows
        // → DbUpdateConcurrencyException.
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (!typeof(Entity).IsAssignableFrom(entityType.ClrType)) continue;
            var id = entityType.FindProperty(nameof(Entity.Id));
            if (id is not null) id.ValueGenerated = ValueGenerated.Never;
        }

        // Transactional outbox — messages published via IPublishEndpoint are stored here and
        // delivered only after SaveChanges commits, giving atomic "save + publish".
        modelBuilder.AddInboxStateEntity();
        modelBuilder.AddOutboxMessageEntity();
        modelBuilder.AddOutboxStateEntity();

        base.OnModelCreating(modelBuilder);
    }
}
