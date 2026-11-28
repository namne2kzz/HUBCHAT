using HUB.Calendar.Domain.Common;

namespace HUB.Calendar.Domain.Entities;

/// <summary>
/// A calendar entry: a titled time span with optional notes and a single reminder.
/// Personal when <see cref="ChannelId"/> is null; otherwise it belongs to that channel and every
/// member of the channel sees it and gets the reminder.
/// </summary>
public sealed class CalendarEvent : Entity
{
    /// <summary>Longest reminder lead time: 7 days.</summary>
    public const int MaxReminderMinutes = 7 * 24 * 60;

    /// <summary>Maximum title length.</summary>
    public const int MaxTitleLength = 200;

    /// <summary>Maximum notes length.</summary>
    public const int MaxNotesLength = 4000;

    private CalendarEvent() { } // EF

    private CalendarEvent(
        Guid workspaceId, Guid? channelId, Guid ownerId, string title, string? notes,
        DateTime startsAtUtc, DateTime endsAtUtc, bool isAllDay, string? color, int? reminderMinutesBefore)
    {
        WorkspaceId           = workspaceId;
        ChannelId             = channelId;
        OwnerId               = ownerId;
        Title                 = title;
        Notes                 = notes;
        StartsAtUtc           = startsAtUtc;
        EndsAtUtc             = endsAtUtc;
        IsAllDay              = isAllDay;
        Color                 = color;
        ReminderMinutesBefore = reminderMinutesBefore;
    }

    /// <summary>Owning workspace (= DASHBOARD repository id).</summary>
    public Guid WorkspaceId { get; private set; }

    /// <summary>Channel the event belongs to; null for a personal event.</summary>
    public Guid? ChannelId { get; private set; }

    /// <summary>User who created the event — the only one who may change or delete it.</summary>
    public Guid OwnerId { get; private set; }

    /// <summary>Event title.</summary>
    public string Title { get; private set; } = default!;

    /// <summary>Free-text notes.</summary>
    public string? Notes { get; private set; }

    /// <summary>UTC start.</summary>
    public DateTime StartsAtUtc { get; private set; }

    /// <summary>UTC end; always later than <see cref="StartsAtUtc"/>.</summary>
    public DateTime EndsAtUtc { get; private set; }

    /// <summary>Whether this covers whole days rather than a time range.</summary>
    public bool IsAllDay { get; private set; }

    /// <summary>Display colour token (not a free-form hex value).</summary>
    public string? Color { get; private set; }

    /// <summary>Minutes before the start to remind; null means no reminder.</summary>
    public int? ReminderMinutesBefore { get; private set; }

    /// <summary>UTC time the reminder was published; null while it is still pending.</summary>
    public DateTime? ReminderSentAtUtc { get; private set; }

    /// <summary>
    /// UTC instant the reminder becomes due. Stored rather than computed so the scanner can filter and
    /// index on it in SQL — EF cannot translate <c>AddMinutes</c> of a nullable column into a WHERE clause.
    /// Null exactly when <see cref="ReminderMinutesBefore"/> is null.
    /// </summary>
    public DateTime? ReminderDueAtUtc { get; private set; }

    /// <summary>Creates an event, validating every invariant.</summary>
    /// <param name="workspaceId">Owning workspace.</param>
    /// <param name="channelId">Channel it belongs to, or null for a personal event.</param>
    /// <param name="ownerId">Creator.</param>
    /// <param name="title">Title (required, trimmed, max 200 chars).</param>
    /// <param name="notes">Optional notes (max 4000 chars).</param>
    /// <param name="startsAtUtc">UTC start.</param>
    /// <param name="endsAtUtc">UTC end; must be after the start.</param>
    /// <param name="isAllDay">True to snap the span to whole UTC days.</param>
    /// <param name="color">Optional colour token.</param>
    /// <param name="reminderMinutesBefore">Reminder lead time in minutes, or null for none.</param>
    /// <returns>The new event.</returns>
    public static CalendarEvent Create(
        Guid workspaceId, Guid? channelId, Guid ownerId, string title, string? notes,
        DateTime startsAtUtc, DateTime endsAtUtc, bool isAllDay, string? color, int? reminderMinutesBefore)
    {
        if (workspaceId == Guid.Empty) throw new DomainException("Workspace is required.");
        if (ownerId == Guid.Empty) throw new DomainException("Owner is required.");

        var cleanTitle = NormalizeTitle(title);
        var cleanNotes = NormalizeNotes(notes);
        var (start, end) = NormalizeSpan(startsAtUtc, endsAtUtc, isAllDay);
        ValidateReminder(reminderMinutesBefore);

        var e = new CalendarEvent(
            workspaceId, channelId, ownerId, cleanTitle, cleanNotes, start, end, isAllDay,
            NormalizeColor(color), reminderMinutesBefore);
        e.RecomputeReminderDue();
        return e;
    }

    /// <summary>Replaces the event's details in one step.</summary>
    /// <param name="title">New title.</param>
    /// <param name="notes">New notes.</param>
    /// <param name="startsAtUtc">New UTC start.</param>
    /// <param name="endsAtUtc">New UTC end.</param>
    /// <param name="isAllDay">New all-day flag.</param>
    /// <param name="color">New colour token.</param>
    /// <param name="reminderMinutesBefore">New reminder lead time, or null for none.</param>
    /// <remarks>
    /// Re-arms the reminder whenever the schedule or the lead time changes, so a moved event is announced
    /// again at its new time instead of staying silent because the old reminder had already gone out.
    /// </remarks>
    public void Update(
        string title, string? notes, DateTime startsAtUtc, DateTime endsAtUtc,
        bool isAllDay, string? color, int? reminderMinutesBefore)
    {
        var cleanTitle = NormalizeTitle(title);
        var cleanNotes = NormalizeNotes(notes);
        var (start, end) = NormalizeSpan(startsAtUtc, endsAtUtc, isAllDay);
        ValidateReminder(reminderMinutesBefore);

        var rescheduled = start != StartsAtUtc || reminderMinutesBefore != ReminderMinutesBefore;

        Title                 = cleanTitle;
        Notes                 = cleanNotes;
        StartsAtUtc           = start;
        EndsAtUtc             = end;
        IsAllDay              = isAllDay;
        Color                 = NormalizeColor(color);
        ReminderMinutesBefore = reminderMinutesBefore;

        if (rescheduled) ReminderSentAtUtc = null;
        RecomputeReminderDue();
        Touch();
    }

    /// <summary>Claims the pending reminder for publishing.</summary>
    /// <returns>
    /// True only on the first call, which marks it sent; false afterwards. The caller publishes only on
    /// true, so a replayed scan — or two scanner instances racing — cannot remind twice.
    /// </returns>
    public bool MarkReminderSent()
    {
        if (ReminderMinutesBefore is null || ReminderSentAtUtc is not null) return false;
        ReminderSentAtUtc = DateTime.UtcNow;
        Touch();
        return true;
    }

    /// <summary>True when the given user may read this event without a channel-membership check.</summary>
    /// <param name="userId">The user asking.</param>
    /// <returns>True for the owner, or for any member of the event's channel.</returns>
    /// <remarks>A channel event still needs the caller to confirm membership; this only settles the owner case.</remarks>
    public bool IsOwnedBy(Guid userId) => OwnerId == userId;

    private void RecomputeReminderDue() =>
        ReminderDueAtUtc = ReminderMinutesBefore is { } m ? StartsAtUtc.AddMinutes(-m) : null;

    private static string NormalizeTitle(string title)
    {
        if (string.IsNullOrWhiteSpace(title)) throw new DomainException("Title is required.");
        var trimmed = title.Trim();
        if (trimmed.Length > MaxTitleLength) throw new DomainException($"Title must be at most {MaxTitleLength} characters.");
        return trimmed;
    }

    private static string? NormalizeNotes(string? notes)
    {
        if (string.IsNullOrWhiteSpace(notes)) return null;
        var trimmed = notes.Trim();
        if (trimmed.Length > MaxNotesLength) throw new DomainException($"Notes must be at most {MaxNotesLength} characters.");
        return trimmed;
    }

    private static string? NormalizeColor(string? color) =>
        string.IsNullOrWhiteSpace(color) ? null : color.Trim();

    private static void ValidateReminder(int? minutes)
    {
        if (minutes is null) return;
        if (minutes < 0) throw new DomainException("Reminder cannot be negative.");
        if (minutes > MaxReminderMinutes) throw new DomainException("Reminder cannot be more than 7 days before the start.");
    }

    /// <summary>
    /// Forces both ends to UTC and, for an all-day event, snaps them to midnight so a day cell matches by
    /// date alone. An all-day span always covers at least one whole day.
    /// </summary>
    private static (DateTime Start, DateTime End) NormalizeSpan(DateTime startsAtUtc, DateTime endsAtUtc, bool isAllDay)
    {
        var start = ToUtc(startsAtUtc);
        var end   = ToUtc(endsAtUtc);

        if (isAllDay)
        {
            start = start.Date;
            end   = end.Date;
            if (end <= start) end = start.AddDays(1);
            return (start, end);
        }

        if (end <= start) throw new DomainException("End must be after the start.");
        return (start, end);
    }

    /// <summary>
    /// Reads a local or unspecified instant as UTC. Clients send ISO-8601 with an offset, which model
    /// binding may surface as Local; an Unspecified value is taken as already-UTC rather than shifted by
    /// the server's own zone, which would silently move an event when the host's timezone changes.
    /// </summary>
    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc         => value,
        DateTimeKind.Local       => value.ToUniversalTime(),
        _                        => DateTime.SpecifyKind(value, DateTimeKind.Utc),
    };
}
