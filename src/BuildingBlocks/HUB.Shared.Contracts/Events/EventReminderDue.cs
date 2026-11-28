namespace HUB.Shared.Contracts.Events;

/// <summary>
/// Published by calendar-service (outbox) when a calendar event's reminder comes due, once per recipient.
/// Consumed by notification-service, which stores an in-app notification and lets its own
/// <see cref="NotificationCreated"/> fan out to email and realtime push.
/// </summary>
/// <remarks>
/// One message per recipient rather than a list, so a failure delivering one person's reminder is retried
/// on its own instead of re-running the whole fan-out.
/// </remarks>
/// <param name="UserId">Recipient.</param>
/// <param name="CalendarEventId">
/// The calendar event, and the notification's idempotency key per user. Named in full because
/// <see cref="IntegrationEvent.EventId"/> already means "id of this message".
/// </param>
/// <param name="ChannelId">Channel the event belongs to; null for a personal event.</param>
/// <param name="Title">Event title, for the notification preview.</param>
/// <param name="StartsAtUtc">UTC start of the event.</param>
public sealed record EventReminderDue(
    Guid UserId,
    Guid CalendarEventId,
    Guid? ChannelId,
    string Title,
    DateTime StartsAtUtc) : IntegrationEvent;
