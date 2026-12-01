namespace HUB.Realtime.WebApi.Calls;

/// <summary>Derives the SFU room name for a call.</summary>
/// <remarks>
/// Derived, never chosen by a client: both sides of a call compute the same name independently, so
/// two people ringing each other at the same moment meet in one room instead of two. It also means
/// a client cannot name a room it was not authorised for — the name is a function of the channel.
/// </remarks>
public static class CallRoomName
{
    /// <summary>Room name for a call held in a channel (including a DM).</summary>
    /// <param name="channelId">The channel the call belongs to.</param>
    /// <returns>A stable room name for that channel.</returns>
    /// <remarks>
    /// One room per channel, reused across calls. A second caller joining an existing channel call
    /// lands in the same room rather than starting a rival one — which is what makes a 1-1 call grow
    /// into a group call without a different code path.
    /// </remarks>
    public static string ForChannel(Guid channelId) => $"channel-{channelId:N}";

    /// <summary>Room name for a call attached to a calendar event.</summary>
    /// <param name="eventId">The calendar event.</param>
    /// <returns>A stable room name for that meeting.</returns>
    public static string ForMeeting(Guid eventId) => $"meeting-{eventId:N}";
}
