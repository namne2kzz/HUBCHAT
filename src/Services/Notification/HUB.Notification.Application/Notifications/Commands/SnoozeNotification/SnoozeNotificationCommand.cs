using MediatR;

namespace HUB.Notification.Application.Notifications.Commands.SnoozeNotification;

/// <summary>Hides a notification until a later instant, after which it resurfaces as unread.</summary>
/// <param name="NotificationId">Notification to snooze.</param>
/// <param name="Minutes">How many minutes to hide it for (clamped 1..1440).</param>
/// <param name="ActingUserId">Owner of the notification.</param>
public sealed record SnoozeNotificationCommand(Guid NotificationId, int Minutes, Guid ActingUserId) : IRequest;
