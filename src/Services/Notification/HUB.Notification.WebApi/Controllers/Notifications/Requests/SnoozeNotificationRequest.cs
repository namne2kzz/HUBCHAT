namespace HUB.Notification.WebApi.Controllers.Notifications.Requests;

/// <summary>Body of POST /notifications/{id}/snooze.</summary>
/// <param name="Minutes">How long to hide the notification for, in minutes (clamped 1..1440).</param>
public sealed record SnoozeNotificationRequest(int Minutes);
