namespace HUB.Calendar.Application.Common.Interfaces;

/// <summary>Answers "is this user in this channel?" from the local membership projection.</summary>
public interface IChannelAccess
{
    /// <summary>Checks channel membership.</summary>
    /// <param name="channelId">The channel.</param>
    /// <param name="userId">The user.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>True when the user is a member.</returns>
    Task<bool> IsMemberAsync(Guid channelId, Guid userId, CancellationToken ct);

    /// <summary>Lists every member of a channel.</summary>
    /// <param name="channelId">The channel.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>The member user ids.</returns>
    Task<IReadOnlyList<Guid>> MembersAsync(Guid channelId, CancellationToken ct);
}
