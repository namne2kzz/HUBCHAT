export enum NotificationType {
  Mention       = 0,
  DirectMessage = 1,
  System        = 2,
  EventReminder = 3,
}

/** Mirrors HUB.Notification.Application.Notifications.DTOs.NotificationDto (camelCased). */
export interface NotificationDto {
  id: string;
  type: NotificationType;
  sourceId: string | null;
  channelId: string | null;
  byUserId: string | null;
  preview: string;
  isRead: boolean;
  createdAt: string;
  /**
   * UTC instant the notification is about — a calendar event's start, for a reminder.
   * Null for kinds that refer to no particular time. Sent as an instant, not formatted text, so it
   * can be rendered in the viewer's own timezone.
   */
  occursAtUtc: string | null;
}

/** Realtime (SignalR) payload. */
export interface NotificationReceivedEvent {
  notification: NotificationDto;
}
