using HUB.Calendar.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace HUB.Calendar.Infrastructure.Persistence.Configurations;

/// <summary>EF mapping for <see cref="CalendarEvent"/>.</summary>
public sealed class CalendarEventConfiguration : IEntityTypeConfiguration<CalendarEvent>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<CalendarEvent> builder)
    {
        builder.ToTable("calendar_events");
        builder.HasKey(e => e.Id);

        builder.Property(e => e.Title).IsRequired().HasMaxLength(CalendarEvent.MaxTitleLength);
        builder.Property(e => e.Notes).HasMaxLength(CalendarEvent.MaxNotesLength);
        builder.Property(e => e.Color).HasMaxLength(16);

        // Month/week view: "events of this workspace overlapping [from, to)".
        builder.HasIndex(e => new { e.WorkspaceId, e.StartsAtUtc });

        // Channel calendar. Partial so personal events (the majority) stay out of it.
        builder.HasIndex(e => new { e.ChannelId, e.StartsAtUtc })
            .HasFilter("\"ChannelId\" IS NOT NULL");

        // The scanner's only query. Partial index holding just the events still owing a reminder, so the
        // once-a-minute scan stays an index seek however large the table grows.
        builder.HasIndex(e => e.ReminderDueAtUtc)
            .HasDatabaseName("ix_calendar_events_reminder_pending")
            .HasFilter("\"ReminderDueAtUtc\" IS NOT NULL AND \"ReminderSentAtUtc\" IS NULL");
    }
}
