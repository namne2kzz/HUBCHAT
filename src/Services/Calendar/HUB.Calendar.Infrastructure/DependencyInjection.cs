using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Infrastructure.Consumers;
using HUB.Calendar.Infrastructure.Messaging;
using HUB.Calendar.Infrastructure.Persistence;
using HUB.Calendar.Infrastructure.Reminders;
using HUB.Shared.Messaging;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace HUB.Calendar.Infrastructure;

/// <summary>Registers calendar persistence, MassTransit (outbox + consumers), and the reminder scanner.</summary>
public static class DependencyInjection
{
    /// <summary>Adds EF Core (PostgreSQL), RabbitMQ with the transactional outbox, and the reminder scanner.</summary>
    /// <param name="services">The service collection.</param>
    /// <param name="configuration">App configuration.</param>
    /// <returns>The same collection for chaining.</returns>
    public static IServiceCollection AddCalendarInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("CalendarDb")
                               ?? throw new InvalidOperationException("Missing connection string 'CalendarDb'.");

        services.AddDbContext<CalendarDbContext>(o => o.UseNpgsql(connectionString));
        services.AddScoped<ICalendarDbContext>(sp => sp.GetRequiredService<CalendarDbContext>());
        services.AddScoped<IIntegrationEventPublisher, IntegrationEventPublisher>();
        services.AddScoped<IChannelAccess, ChannelAccess>();

        var scanner = configuration.GetSection(ReminderScannerOptions.SectionName).Get<ReminderScannerOptions>()
                      ?? new ReminderScannerOptions();
        services.AddSingleton(scanner);
        services.AddScoped<ReminderDispatcher>();
        services.AddHostedService<ReminderScannerService>();

        services.AddHubMessaging(configuration, bus =>
        {
            // Membership mirror — lets the reminder scanner resolve a channel event's recipients locally.
            bus.AddConsumer<ChannelMemberAddedConsumer>();
            bus.AddConsumer<ChannelMemberRemovedConsumer>();

            // Transactional outbox stored in CalendarDbContext; delivered to RabbitMQ after commit.
            bus.AddEntityFrameworkOutbox<CalendarDbContext>(o =>
            {
                o.UsePostgres();
                o.UseBusOutbox();
            });
        });

        return services;
    }
}
