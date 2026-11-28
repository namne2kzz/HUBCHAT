namespace HUB.Chat.Domain.Enums;

/// <summary>
/// How much a member wants to hear from one channel, overriding their global default
/// (screen spec page 18, "Notifications · #channel").
/// </summary>
public enum ChannelNotificationLevel
{
    /// <summary>Follow the user's global setting. The default for every membership.</summary>
    Default = 0,

    /// <summary>Notify for every new message.</summary>
    AllMessages = 1,

    /// <summary>Notify for @mentions and direct messages only.</summary>
    MentionsAndDms = 2,

    /// <summary>Notify for @mentions only.</summary>
    MentionsOnly = 3,

    /// <summary>Never notify for this channel.</summary>
    Nothing = 4,
}
