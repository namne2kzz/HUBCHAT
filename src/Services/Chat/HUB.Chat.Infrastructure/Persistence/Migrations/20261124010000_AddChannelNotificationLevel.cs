using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HUB.Chat.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddChannelNotificationLevel : Migration
    {
        /// <inheritdoc />
        /// <remarks>
        /// NotificationLevel defaults to 0 (Default = follow the global setting), which is what every
        /// existing membership already does, so no backfill is needed. MutedUntil is nullable because
        /// an indefinite mute — the only kind that existed before — has no expiry.
        /// </remarks>
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "NotificationLevel",
                table: "channel_members",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTime>(
                name: "MutedUntil",
                table: "channel_members",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "NotificationLevel", table: "channel_members");
            migrationBuilder.DropColumn(name: "MutedUntil", table: "channel_members");
        }
    }
}
