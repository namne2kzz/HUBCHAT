using HUB.Notification.Application.Common.Interfaces;
using HUB.Notification.Domain.Entities;
using HUB.Notification.Domain.Enums;
using HUB.Shared.Contracts.Events;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Notification.Application.Notifications.Commands.CreateNotification;

/// <summary>Handles <see cref="CreateEventReminderNotificationCommand"/> (idempotent per user+event).</summary>
/// <param name="db">Notification persistence context.</param>
/// <param name="events">Integration event publisher (transactional outbox).</param>
public sealed class CreateEventReminderNotificationHandler(INotificationDbContext db, IIntegrationEventPublisher events)
    : IRequestHandler<CreateEventReminderNotificationCommand>
{
    /// <summary>Stores the reminder (skipping duplicates) and announces it via <see cref="NotificationCreated"/>.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>A task that completes when the notification is stored.</returns>
    /// <remarks>
    /// Same shape as the mention handler: broker redelivery is stopped by the endpoint inbox, this lookup
    /// covers a different message describing the same reminder, and the unique index
    /// (UserId, SourceId, Type) is the last guard if two race. Email and realtime push hang off
    /// <see cref="NotificationCreated"/>, which the outbox releases only once this insert commits.
    /// </remarks>
    public async Task Handle(CreateEventReminderNotificationCommand request, CancellationToken ct)
    {
        var exists = await db.Notifications.AsNoTracking().AnyAsync(
            n => n.UserId == request.UserId
                 && n.SourceId == request.EventId
                 && n.Type == NotificationType.EventReminder, ct);
        if (exists) return;

        var notification = UserNotification.EventReminder(
            request.UserId, request.EventId, request.ChannelId, request.Preview, request.StartsAtUtc);
        db.Notifications.Add(notification);

        await events.PublishAsync(new NotificationCreated(
            notification.Id, notification.UserId, (int)notification.Type, notification.SourceId,
            notification.ChannelId, notification.ByUserId, notification.Preview, notification.CreatedAt,
            notification.OccursAtUtc), ct);

        await db.SaveChangesAsync(ct);
    }
}
