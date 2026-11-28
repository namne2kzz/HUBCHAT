namespace HUB.Calendar.Domain.Entities;

/// <summary>
/// Local copy of "user X is in channel Y", kept up to date from chat-service's
/// <c>ChannelMemberAdded</c>/<c>ChannelMemberRemoved</c> events.
/// </summary>
/// <remarks>
/// Exists so the reminder scanner can resolve a channel event's recipients with a local query. The
/// alternative — calling chat-service once per event inside a loop that runs every minute — turns a
/// routine scan into a fan-out of network calls. Not an aggregate: no invariants, no behaviour, just a
/// projection of someone else's state.
/// </remarks>
public sealed class ChannelMember
{
    private ChannelMember() { } // EF

    private ChannelMember(Guid channelId, Guid userId)
    {
        ChannelId = channelId;
        UserId    = userId;
    }

    /// <summary>The channel.</summary>
    public Guid ChannelId { get; private set; }

    /// <summary>The member.</summary>
    public Guid UserId { get; private set; }

    /// <summary>UTC time this row was written.</summary>
    public DateTime CreatedAt { get; private set; } = DateTime.UtcNow;

    /// <summary>Creates a membership row.</summary>
    /// <param name="channelId">The channel.</param>
    /// <param name="userId">The member.</param>
    /// <returns>The new row.</returns>
    public static ChannelMember Create(Guid channelId, Guid userId) => new(channelId, userId);
}
