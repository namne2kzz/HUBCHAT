using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HUB.Notification.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddNotificationOccursAt : Migration
    {
        /// <inheritdoc />
        /// <remarks>
        /// Nullable with no default: only reminders carry a time, and existing rows genuinely have none.
        /// Backfilling old reminders is not worth it — their preview text already holds the time, and
        /// they are historical.
        /// </remarks>
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "OccursAtUtc",
                table: "notifications",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "OccursAtUtc",
                table: "notifications");
        }
    }
}
