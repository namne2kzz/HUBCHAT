using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HUB.Chat.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddMessageFullTextSearch : Migration
    {
        /// <inheritdoc />
        /// <remarks>
        /// Replaces <c>LIKE '%term%'</c> search, which cannot use an index and degrades linearly with
        /// message count, with a GIN index over <c>to_tsvector('simple', "Body")</c>.
        ///
        /// An *expression* index rather than a stored tsvector column: a column would need a property
        /// on the Message entity, and that would put NpgsqlTypes into HUB.Chat.Domain, a project with
        /// no package references by design. The cost is that the expression in the query must match
        /// this one exactly — see <c>ChatDbContext.SearchByBody</c> — or the planner silently falls
        /// back to a sequential scan.
        ///
        /// 'simple' rather than 'english': these channels carry Vietnamese as often as English, and
        /// the English stemmer only helps one of them. No stemming means "running" will not match
        /// "runs"; revisit if the workspace becomes English-only.
        ///
        /// CONCURRENTLY is deliberately NOT used: it cannot run inside the transaction EF wraps a
        /// migration in. The messages table is small enough at current volumes that the brief write
        /// lock is acceptable; for a large production table, build this index out of band instead.
        /// </remarks>
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                """
                CREATE INDEX IF NOT EXISTS "IX_messages_body_fts"
                ON messages
                USING GIN (to_tsvector('simple', "Body"));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""DROP INDEX IF EXISTS "IX_messages_body_fts";""");
        }
    }
}
