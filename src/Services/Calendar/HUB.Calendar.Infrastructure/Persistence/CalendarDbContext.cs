using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Domain.Entities;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace HUB.Calendar.Infrastructure.Persistence;

/// <summary>EF Core context for the calendar bounded context (database <c>hub_calendar</c>). Hosts the MassTransit outbox.</summary>
/// <param name="options">Context options.</param>
public sealed class CalendarDbContext(DbContextOptions<CalendarDbContext> options) : DbContext(options), ICalendarDbContext
{
    /// <inheritdoc />
    public DbSet<CalendarEvent> Events => Set<CalendarEvent>();

    /// <inheritdoc />
    public DbSet<ChannelMember> ChannelMembers => Set<ChannelMember>();

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(CalendarDbContext).Assembly);
        modelBuilder.AddInboxStateEntity();
        modelBuilder.AddOutboxMessageEntity();
        modelBuilder.AddOutboxStateEntity();
        base.OnModelCreating(modelBuilder);
    }
}
