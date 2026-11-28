using HUB.Notification.Application.Common.Exceptions;
using HUB.Notification.Application.Common.Interfaces;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Notification.Application.Notifications.Commands.SnoozeNotification;

/// <summary>Handles <see cref="SnoozeNotificationCommand"/>.</summary>
/// <param name="db">Notification persistence context.</param>
public sealed class SnoozeNotificationHandler(INotificationDbContext db)
    : IRequestHandler<SnoozeNotificationCommand>
{
    /// <summary>Snoozes the notification; 404 when it is not this user's.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    public async Task Handle(SnoozeNotificationCommand request, CancellationToken ct)
    {
        var notification = await db.Notifications
            .FirstOrDefaultAsync(n => n.Id == request.NotificationId && n.UserId == request.ActingUserId, ct)
            ?? throw new NotFoundException("Notification not found.");

        // Clamped rather than validated away: the UI offers fixed presets, so an odd value is a bug
        // in a caller, not something worth failing a user's "remind me later" over.
        var minutes = Math.Clamp(request.Minutes, 1, 1440);
        notification.SnoozeUntil(DateTime.UtcNow.AddMinutes(minutes));
        await db.SaveChangesAsync(ct);
    }
}
