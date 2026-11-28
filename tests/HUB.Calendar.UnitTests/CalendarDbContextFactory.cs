using HUB.Calendar.Infrastructure.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.UnitTests;

/// <summary>Creates an isolated <see cref="CalendarDbContext"/> on a private SQLite database.</summary>
/// <remarks>
/// The production context runs unchanged: nothing in this bounded context's mapping is PostgreSQL-only
/// in a way SQLite rejects — the partial indexes use plain SQL filters, which SQLite also supports.
///
/// The connection is held open by the returned lease because a SQLite in-memory database lives only as
/// long as a connection to it. What this cannot prove: index *usage* and Npgsql's own LINQ
/// translation. Anything turning on those belongs in an integration test against a real PostgreSQL.
/// </remarks>
public static class CalendarDbContextFactory
{
    /// <summary>Creates a context with the schema already built.</summary>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>A lease owning the context and its connection.</returns>
    public static async Task<Lease> CreateAsync(CancellationToken ct = default)
    {
        var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(ct);

        var context = Create(connection);
        await context.Database.EnsureCreatedAsync(ct);

        return new Lease(context, connection);
    }

    private static CalendarDbContext Create(SqliteConnection connection) =>
        new(new DbContextOptionsBuilder<CalendarDbContext>().UseSqlite(connection).Options);

    /// <summary>Owns a test context and the connection its database lives on.</summary>
    /// <param name="context">The context under test.</param>
    /// <param name="connection">The open connection.</param>
    public sealed class Lease(CalendarDbContext context, SqliteConnection connection) : IAsyncDisposable
    {
        /// <summary>The context under test.</summary>
        public CalendarDbContext Context { get; } = context;

        /// <summary>Opens a second context over the same database, for asserting what was persisted.</summary>
        /// <returns>A new context the caller must dispose.</returns>
        public CalendarDbContext NewContext() => CalendarDbContextFactory.Create(connection);

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            await Context.DisposeAsync();
            await connection.DisposeAsync();
        }
    }
}
