using HUB.Notification.Domain.Enums;

namespace HUB.Notification.Application.Notifications.DTOs;

/// <summary>Read model for a notification.</summary>
/// <param name="Id">Notification id.</param>
/// <param name="Type">Notification kind.</param>
/// <param name="SourceId">Source entity id (message id, calendar event id…).</param>
/// <param name="ChannelId">Related channel, if any.</param>
/// <param name="ByUserId">User who triggered it; null for scheduled notifications.</param>
/// <param name="Preview">Short preview text, with no time in it.</param>
/// <param name="IsRead">Whether the recipient has read it.</param>
/// <param name="CreatedAt">UTC time the notification was created.</param>
/// <param name="OccursAtUtc">
/// UTC instant the notification is about (a reminder's event start); null when it refers to no
/// particular time. The client formats it in the viewer's timezone.
/// </param>
public sealed record NotificationDto(
    Guid Id,
    NotificationType Type,
    Guid? SourceId,
    Guid? ChannelId,
    Guid? ByUserId,
    string Preview,
    bool IsRead,
    DateTime CreatedAt,
    DateTime? OccursAtUtc);
