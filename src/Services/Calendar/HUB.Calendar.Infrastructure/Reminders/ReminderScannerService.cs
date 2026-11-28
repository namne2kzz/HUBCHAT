using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace HUB.Calendar.Infrastructure.Reminders;

/// <summary>Runs <see cref="ReminderDispatcher"/> on a timer for as long as the service is up.</summary>
/// <param name="scopeFactory">Scope factory — each pass needs its own scoped DbContext.</param>
/// <param name="options">Scanner tuning.</param>
/// <param name="logger">Logger.</param>
public sealed class ReminderScannerService(
    IServiceScopeFactory scopeFactory,
    ReminderScannerOptions options,
    ILogger<ReminderScannerService> logger) : BackgroundService
{
    /// <summary>Scans for due reminders every interval until the host stops.</summary>
    /// <param name="stoppingToken">Signalled when the host is shutting down.</param>
    /// <returns>A task that completes when the loop exits.</returns>
    /// <remarks>
    /// Every pass is wrapped: one failed scan (a DB blip, a broker hiccup) must not end the loop, or
    /// reminders stop silently until someone restarts the service. The next tick simply tries again, and
    /// nothing is lost because an event stays unclaimed until a pass commits.
    /// </remarks>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Enabled)
        {
            logger.LogInformation("Reminder scanner is disabled by configuration.");
            return;
        }

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(options.IntervalSeconds));

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var dispatcher = scope.ServiceProvider.GetRequiredService<ReminderDispatcher>();
                await dispatcher.RunOnceAsync(DateTime.UtcNow, options.BatchSize, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break; // shutting down
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Reminder scan failed; retrying at the next interval.");
            }

            try { await timer.WaitForNextTickAsync(stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
