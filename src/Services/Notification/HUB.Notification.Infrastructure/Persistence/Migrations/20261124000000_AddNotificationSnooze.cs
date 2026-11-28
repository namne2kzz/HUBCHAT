using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HUB.Notification.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddNotificationSnooze : Migration
    {
        /// <inheritdoc />
        /// <remarks>
        /// Nullable with no default: null means "not snoozed", which is every existing row. The list
        /// query filters on it, so it is covered by the existing (UserId, CreatedAt) index rather than
        /// one of its own — snoozed rows are a small minority.
        /// </remarks>
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "SnoozedUntil",
                table: "notifications",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SnoozedUntil",
                table: "notifications");
        }
    }
}
