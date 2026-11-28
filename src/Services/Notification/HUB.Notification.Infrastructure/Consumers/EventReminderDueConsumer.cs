using HUB.Notification.Application.Notifications.Commands.CreateNotification;
using HUB.Shared.Contracts.Events;
using MassTransit;
using MediatR;

namespace HUB.Notification.Infrastructure.Consumers;

/// <summary>Consumes <see cref="EventReminderDue"/> and creates an in-app reminder via MediatR.</summary>
/// <param name="mediator">MediatR sender.</param>
public sealed class EventReminderDueConsumer(ISender mediator) : IConsumer<EventReminderDue>
{
    /// <summary>Maps the event to a create-notification command.</summary>
    /// <param name="context">The consume context carrying the event.</param>
    /// <returns>A task that completes when the notification is stored.</returns>
    public Task Consume(ConsumeContext<EventReminderDue> context)
    {
        var e = context.Message;
        return mediator.Send(
            new CreateEventReminderNotificationCommand(
                e.UserId, e.CalendarEventId, e.ChannelId, e.Title, e.StartsAtUtc),
            context.CancellationToken);
    }
}
