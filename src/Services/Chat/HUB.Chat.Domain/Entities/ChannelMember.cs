using HUB.Chat.Domain.Common;
using HUB.Chat.Domain.Enums;

namespace HUB.Chat.Domain.Entities;

/// <summary>Membership of a user in a <see cref="Channel"/> (part of the Channel aggregate).</summary>
public sealed class ChannelMember : Entity
{
    private ChannelMember() { } // EF

    internal ChannelMember(Guid channelId, Guid userId, ChannelMemberRole role)
    {
        ChannelId = channelId;
        UserId    = userId;
        Role      = role;
        JoinedAt  = DateTime.UtcNow;
    }

    /// <summary>Owning channel id.</summary>
    public Guid ChannelId { get; private set; }

    /// <summary>Member user id (from DASHBOARD identity).</summary>
    public Guid UserId { get; private set; }

    /// <summary>Role within the channel.</summary>
    public ChannelMemberRole Role { get; private set; }

    /// <summary>
    /// Whether the member muted notifications for this channel. Kept alongside
    /// <see cref="NotificationLevel"/>: muting also hides the unread badge and sinks the channel to
    /// the bottom of the list, which a notification level alone does not do.
    /// </summary>
    public bool Muted { get; private set; }

    /// <summary>How much this member wants to hear from this channel; Default follows their global setting.</summary>
    public ChannelNotificationLevel NotificationLevel { get; private set; } = ChannelNotificationLevel.Default;

    /// <summary>While set and in the future, the channel is muted until that instant.</summary>
    public DateTime? MutedUntil { get; private set; }

    /// <summary>Timestamp of the last message the member has read (for unread counts).</summary>
    public DateTime? LastReadAt { get; private set; }

    /// <summary>When the member joined.</summary>
    public DateTime JoinedAt { get; private set; }

    /// <summary>Marks the channel read up to <paramref name="readAt"/>.</summary>
    /// <param name="readAt">The point in time read up to (usually a message timestamp).</param>
    /// <returns>True when the read point moved forward; false when it was already at or past it (never moves back).</returns>
    public bool MarkRead(DateTime readAt)
    {
        if (LastReadAt is not null && readAt <= LastReadAt) return false;
        LastReadAt = readAt;
        return true;
    }

    /// <summary>Changes this member's role.</summary>
    /// <param name="role">The new role.</param>
    public void ChangeRole(ChannelMemberRole role) => Role = role;

    /// <summary>
    /// Sets this member's per-channel notification preferences.
    /// </summary>
    /// <param name="level">How much to hear from this channel.</param>
    /// <param name="muted">Whether to hide the badge and sink the channel in the list.</param>
    /// <param name="mutedUntil">When a temporary mute lapses; null for an indefinite one.</param>
    /// <exception cref="ArgumentException">When <paramref name="mutedUntil"/> is in the past.</exception>
    public void SetNotifications(ChannelNotificationLevel level, bool muted, DateTime? mutedUntil)
    {
        if (mutedUntil is { } until && until <= DateTime.UtcNow)
            throw new ArgumentException("Mute expiry must be in the future.", nameof(mutedUntil));

        NotificationLevel = level;
        Muted = muted;
        // Only a mute can carry an expiry; keeping one on an unmuted member would silently
        // re-mute them when some later code checks the date.
        MutedUntil = muted ? mutedUntil : null;
    }
}
