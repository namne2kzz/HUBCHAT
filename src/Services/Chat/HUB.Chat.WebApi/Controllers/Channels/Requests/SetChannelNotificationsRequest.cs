using HUB.Chat.Domain.Enums;

namespace HUB.Chat.WebApi.Controllers.Channels.Requests;

/// <summary>Body of PUT /channels/{id}/notifications.</summary>
/// <param name="Level">How much to hear from this channel; Default follows the global setting.</param>
/// <param name="Muted">Whether to hide the badge and sink the channel in the list.</param>
/// <param name="MuteMinutes">Minutes to mute for; null for an indefinite mute. Ignored when not muted.</param>
public sealed record SetChannelNotificationsRequest(
    ChannelNotificationLevel Level,
    bool Muted,
    int? MuteMinutes);
