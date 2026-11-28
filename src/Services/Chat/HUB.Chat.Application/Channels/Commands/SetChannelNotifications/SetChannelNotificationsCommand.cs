using HUB.Chat.Domain.Enums;
using MediatR;

namespace HUB.Chat.Application.Channels.Commands.SetChannelNotifications;

/// <summary>Sets the caller's per-channel notification preferences.</summary>
/// <param name="ChannelId">The channel.</param>
/// <param name="Level">How much to hear from it; Default follows the global setting.</param>
/// <param name="Muted">Whether to hide the badge and sink the channel in the list.</param>
/// <param name="MuteMinutes">Minutes to mute for; null for an indefinite mute. Ignored when not muted.</param>
/// <param name="ActingUserId">The member changing their own settings.</param>
public sealed record SetChannelNotificationsCommand(
    Guid ChannelId,
    ChannelNotificationLevel Level,
    bool Muted,
    int? MuteMinutes,
    Guid ActingUserId) : IRequest;
