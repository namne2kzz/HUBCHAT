using HUB.Notification.Domain.Common;
using HUB.Notification.Domain.Enums;

namespace HUB.Notification.Domain.Entities;

/// <summary>An in-app notification delivered to a user. (Named UserNotification to avoid clashing with the HUB.Notification namespace.)</summary>
public sealed class UserNotification : Entity
{
    private UserNotification() { } // EF

    private UserNotification(
        Guid userId, NotificationType type, Guid? sourceId, Guid? channelId, Guid? byUserId,
        string preview, DateTime? occursAtUtc = null)
    {
        UserId      = userId;
        Type        = type;
        SourceId    = sourceId;
        ChannelId   = channelId;
        ByUserId    = byUserId;
        Preview     = preview;
        OccursAtUtc = occursAtUtc;
    }

    /// <summary>Recipient user id.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Notification kind.</summary>
    public NotificationType Type { get; private set; }

    /// <summary>Source entity id (e.g. message id).</summary>
    public Guid? SourceId { get; private set; }

    /// <summary>Channel the notification relates to.</summary>
    public Guid? ChannelId { get; private set; }

    /// <summary>User who triggered the notification.</summary>
    public Guid? ByUserId { get; private set; }

    /// <summary>Short preview text.</summary>
    public string Preview { get; private set; } = string.Empty;

    /// <summary>
    /// UTC instant the notification is *about* — a calendar event's start, for a reminder.
    /// Null for kinds that refer to no particular time (mentions, DMs).
    /// </summary>
    /// <remarks>
    /// Carried as an instant rather than baked into <see cref="Preview"/> so the client can render it in
    /// the viewer's own timezone. This service does not know that zone, so a preview it formats can only
    /// say UTC — which every reader outside UTC then has to convert in their head.
    /// </remarks>
    public DateTime? OccursAtUtc { get; private set; }

    /// <summary>Whether the recipient has read it.</summary>
    public bool IsRead { get; private set; }

    /// <summary>UTC time it was read; null if unread.</summary>
    public DateTime? ReadAt { get; private set; }

    /// <summary>
    /// While set and in the future, the notification is hidden from the list and does not count as
    /// unread — "remind me again in 10 minutes" for a reminder the recipient cannot act on yet.
    /// </summary>
    public DateTime? SnoozedUntil { get; private set; }

    /// <summary>Creates a mention notification.</summary>
    public static UserNotification Mention(Guid userId, Guid messageId, Guid channelId, Guid byUserId, string preview) =>
        new(userId, NotificationType.Mention, messageId, channelId, byUserId, preview);

    /// <summary>Creates a reminder for an upcoming calendar event.</summary>
    /// <param name="userId">Recipient.</param>
    /// <param name="eventId">The calendar event — the source id, so the unique index dedupes per user.</param>
    /// <param name="channelId">Channel the event belongs to; null for a personal event.</param>
    /// <param name="preview">Short preview text — the event title, without a time.</param>
    /// <param name="startsAtUtc">UTC start of the event, for the client to render in the viewer's zone.</param>
    /// <returns>The new notification.</returns>
    /// <remarks>
    /// No <c>ByUserId</c>: the scanner raises it on a schedule, not a person. The time is kept out of
    /// <paramref name="preview"/> and passed separately so it can be shown in local time.
    /// </remarks>
    public static UserNotification EventReminder(
        Guid userId, Guid eventId, Guid? channelId, string preview, DateTime startsAtUtc) =>
        new(userId, NotificationType.EventReminder, eventId, channelId, byUserId: null, preview, startsAtUtc);

    /// <summary>Marks the notification read (idempotent).</summary>
    public void MarkRead()
    {
        if (IsRead) return;
        IsRead = true;
        ReadAt = DateTime.UtcNow;
    }

    /// <summary>
    /// Hides the notification until a later instant and clears any read flag, so it surfaces again
    /// as unread when the time comes.
    /// </summary>
    /// <param name="until">UTC instant to resurface at; must be in the future.</param>
    /// <exception cref="ArgumentException">When <paramref name="until"/> is not in the future.</exception>
    public void SnoozeUntil(DateTime until)
    {
        if (until <= DateTime.UtcNow) throw new ArgumentException("Snooze time must be in the future.", nameof(until));
        SnoozedUntil = until;
        IsRead = false;
        ReadAt = null;
    }
}
