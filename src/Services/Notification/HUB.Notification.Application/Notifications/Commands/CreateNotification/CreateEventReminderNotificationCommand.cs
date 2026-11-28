using MediatR;

namespace HUB.Notification.Application.Notifications.Commands.CreateNotification;

/// <summary>Creates an event-reminder notification for a user (invoked by the EventReminderDue consumer).</summary>
/// <param name="UserId">Recipient.</param>
/// <param name="EventId">The calendar event; doubles as the idempotency key per user.</param>
/// <param name="ChannelId">Channel the event belongs to; null for a personal event.</param>
/// <param name="Preview">Short preview text — the event title, without a time.</param>
/// <param name="StartsAtUtc">UTC start of the event, rendered client-side in the viewer's timezone.</param>
public sealed record CreateEventReminderNotificationCommand(
    Guid UserId, Guid EventId, Guid? ChannelId, string Preview, DateTime StartsAtUtc) : IRequest;
