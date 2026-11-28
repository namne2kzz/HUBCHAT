using HUB.Chat.Application.Common.Exceptions;
using HUB.Chat.Application.Common.Interfaces;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace HUB.Chat.Application.Channels.Commands.SetChannelNotifications;

/// <summary>Handles <see cref="SetChannelNotificationsCommand"/>.</summary>
/// <param name="db">Chat persistence context.</param>
public sealed class SetChannelNotificationsHandler(IChatDbContext db)
    : IRequestHandler<SetChannelNotificationsCommand>
{
    /// <summary>Applies the preferences to the caller's own membership; 404 when they are not a member.</summary>
    /// <param name="request">The command.</param>
    /// <param name="ct">Cancellation token.</param>
    public async Task Handle(SetChannelNotificationsCommand request, CancellationToken ct)
    {
        // Only ever the caller's own membership — these are personal preferences, so there is no
        // role check to make and no way to change someone else's.
        var channel = await db.Channels
            .Include(c => c.Members)
            .FirstOrDefaultAsync(c => c.Id == request.ChannelId, ct)
            ?? throw new NotFoundException("Channel not found.");

        var member = channel.Members.FirstOrDefault(m => m.UserId == request.ActingUserId)
            ?? throw new NotFoundException("You are not a member of this channel.");

        DateTime? mutedUntil = request.Muted && request.MuteMinutes is { } minutes
            ? DateTime.UtcNow.AddMinutes(Math.Clamp(minutes, 1, 60 * 24 * 7))
            : null;

        member.SetNotifications(request.Level, request.Muted, mutedUntil);
        await db.SaveChangesAsync(ct);
    }
}
