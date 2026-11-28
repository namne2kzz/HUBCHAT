namespace HUB.Calendar.Infrastructure.Reminders;

/// <summary>Tuning for the reminder scanner.</summary>
public sealed class ReminderScannerOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "ReminderScanner";

    /// <summary>Seconds between scans. A minute matches the finest reminder granularity the UI offers.</summary>
    public int IntervalSeconds { get; init; } = 60;

    /// <summary>
    /// Most events handled in one scan. Caps the work (and the outbox burst) of a single pass; leftovers
    /// are picked up by the next one a minute later.
    /// </summary>
    public int BatchSize { get; init; } = 200;

    /// <summary>Set false to disable reminders entirely (useful in tests and local runs).</summary>
    public bool Enabled { get; init; } = true;
}
