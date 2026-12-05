using System.Security.Claims;
using HUB.Realtime.WebApi.Channels;
using HUB.Realtime.WebApi.Presence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace HUB.Realtime.WebApi.Hubs;

/// <summary>SignalR hub for realtime chat: channel groups, typing, and presence. Backed by a Redis backplane.</summary>
/// <param name="presence">Redis presence store (online/away tracking).</param>
/// <param name="channelAccess">Cached membership check guarding channel subscriptions.</param>
/// <param name="subscriptions">Index of who is in each channel group, so non-members can be revoked on a visibility change.</param>
[Authorize]
public sealed class ChatHub(
    IPresenceStore presence,
    IChannelAccessService channelAccess,
    IChannelSubscriptions subscriptions) : Hub
{
    /// <summary>Group name for a channel's subscribers.</summary>
    public static string ChannelGroup(Guid channelId) => $"channel:{channelId}";

    /// <inheritdoc />
    public override async Task OnConnectedAsync()
    {
        if (CurrentUserId() is { } uid)
        {
            var status = await presence.AddConnectionAsync(uid, Context.ConnectionId, Context.ConnectionAborted);
            if (status is { } s)
                await Clients.All.SendAsync("presenceChanged", new { userId = uid, status = s.ToString() });
        }
        await base.OnConnectedAsync();
    }

    /// <inheritdoc />
    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (CurrentUserId() is { } uid)
        {
            var becameOffline = await presence.RemoveConnectionAsync(uid, Context.ConnectionId, CancellationToken.None);
            if (becameOffline)
                await Clients.All.SendAsync("presenceChanged", new { userId = uid, status = "Offline" });
        }
        await subscriptions.RemoveConnectionAsync(Context.ConnectionId, CancellationToken.None);
        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>Subscribes the caller's connection to a channel's realtime stream.</summary>
    /// <param name="channelId">Channel to join.</param>
    /// <remarks>
    /// Membership is verified against chat-service (cached) before the connection joins the group. Without
    /// this, knowing a channel id was enough to receive every message pushed to it. Throws
    /// <see cref="HubException"/> on refusal so the client sees the rejection instead of silently joining
    /// nothing.
    /// </remarks>
    /// <exception cref="HubException">Thrown when the caller is unauthenticated or not allowed to join.</exception>
    public async Task JoinChannel(Guid channelId)
    {
        if (CurrentUserId() is not { } userId)
            throw new HubException("Not authenticated.");

        if (!await channelAccess.CanJoinAsync(channelId, userId, Context.ConnectionAborted))
            throw new HubException("You are not allowed to join this channel.");

        await Groups.AddToGroupAsync(Context.ConnectionId, ChannelGroup(channelId));
        await subscriptions.AddAsync(channelId, Context.ConnectionId, userId, Context.ConnectionAborted);
    }

    /// <summary>Unsubscribes the caller's connection from a channel.</summary>
    /// <param name="channelId">Channel to leave.</param>
    public async Task LeaveChannel(Guid channelId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, ChannelGroup(channelId));
        await subscriptions.RemoveAsync(channelId, Context.ConnectionId, Context.ConnectionAborted);
    }

    /// <summary>Broadcasts that the caller started typing in a channel.</summary>
    /// <param name="channelId">Channel id.</param>
    public Task StartTyping(Guid channelId) =>
        Clients.OthersInGroup(ChannelGroup(channelId)).SendAsync("typingStarted", new { channelId, userId = CurrentUserId() });

    /// <summary>Broadcasts that the caller stopped typing in a channel.</summary>
    /// <param name="channelId">Channel id.</param>
    public Task StopTyping(Guid channelId) =>
        Clients.OthersInGroup(ChannelGroup(channelId)).SendAsync("typingStopped", new { channelId, userId = CurrentUserId() });

    /// <summary>Refreshes the caller's presence TTL. Client should call periodically (e.g. every 30s).</summary>
    public Task Heartbeat() =>
        CurrentUserId() is { } uid ? presence.HeartbeatAsync(uid, Context.ConnectionAborted) : Task.CompletedTask;

    /// <summary>Sets the caller's manual presence status and broadcasts it to everyone.</summary>
    /// <param name="status">Desired status (1 = Active/auto, 2 = Away, 3 = Do Not Disturb). Anything else is treated as Active.</param>
    public async Task SetStatus(int status)
    {
        if (CurrentUserId() is not { } uid) return;
        var desired   = Enum.IsDefined(typeof(PresenceStatus), status) && status != (int)PresenceStatus.Offline
            ? (PresenceStatus)status
            : PresenceStatus.Online;
        var effective = await presence.SetManualStatusAsync(uid, desired, Context.ConnectionAborted);
        await Clients.All.SendAsync("presenceChanged", new { userId = uid, status = effective.ToString() });
    }

    /// <summary>Maximum length of a custom status note; longer text is truncated.</summary>
    private const int CustomStatusMaxLen = 100;

    /// <summary>
    /// Sets (or clears) the caller's custom status and broadcasts it to everyone (CF-19).
    /// Empty emoji+text clears. An expiry in the past also clears.
    /// </summary>
    /// <param name="emoji">A single emoji, or empty.</param>
    /// <param name="text">The status note; truncated to 100 chars.</param>
    /// <param name="expiresAtUnixMs">Auto-clear time in Unix ms, or null for "don't clear".</param>
    public async Task SetCustomStatus(string? emoji, string? text, long? expiresAtUnixMs)
    {
        if (CurrentUserId() is not { } uid) return;

        var trimmedText = (text ?? string.Empty).Trim();
        if (trimmedText.Length > CustomStatusMaxLen) trimmedText = trimmedText[..CustomStatusMaxLen];
        var expires = expiresAtUnixMs is { } ms ? DateTimeOffset.FromUnixTimeMilliseconds(ms) : (DateTimeOffset?)null;

        var stored = await presence.SetCustomStatusAsync(
            uid, new CustomStatus((emoji ?? string.Empty).Trim(), trimmedText, expires), Context.ConnectionAborted);

        await Clients.All.SendAsync("customStatusChanged", new
        {
            userId = uid,
            emoji = stored?.Emoji ?? string.Empty,
            text = stored?.Text ?? string.Empty,
            expiresAt = stored?.ExpiresAt?.ToString("o"),
        });
    }

    /// <summary>
    /// Rings everyone else in a channel: a call has started and they may join.
    /// </summary>
    /// <param name="channelId">Channel whose call room is open.</param>
    /// <remarks>
    /// Only a signal — it carries no token and grants nothing. A recipient who acts on it still has
    /// to ask <c>/api/v1/calls/token</c>, which re-checks membership, so a forged ring buys nothing
    /// but a dismissable prompt. The caller must already be subscribed to the channel group, which
    /// JoinChannel gates on membership.
    /// </remarks>
    public Task RingChannel(Guid channelId) =>
        Clients.OthersInGroup(ChannelGroup(channelId)).SendAsync(
            "callStarted", new { channelId, byUserId = CurrentUserId() });

    /// <summary>Tells the channel the caller has left the call room.</summary>
    /// <param name="channelId">Channel whose call the caller left.</param>
    /// <remarks>
    /// The SFU knows who is in a room, but the people who never joined do not — this is what clears
    /// a ringing prompt on the devices that ignored it.
    /// </remarks>
    public Task EndCall(Guid channelId) =>
        Clients.OthersInGroup(ChannelGroup(channelId)).SendAsync(
            "callEnded", new { channelId, byUserId = CurrentUserId() });

    /// <summary>Declines a ringing call, so the caller sees it was refused rather than timing out.</summary>
    /// <param name="channelId">Channel whose call is being declined.</param>
    public Task DeclineCall(Guid channelId) =>
        Clients.OthersInGroup(ChannelGroup(channelId)).SendAsync(
            "callDeclined", new { channelId, byUserId = CurrentUserId() });

    /// <summary>Invites someone who is not in the channel to join the call happening in it.</summary>
    /// <param name="channelId">Channel whose call the invitee is asked to join.</param>
    /// <param name="inviteeUserId">Who to invite.</param>
    /// <param name="eventTitle">What the meeting is called, for the prompt's wording.</param>
    /// <remarks>
    /// Addressed to the invitee's own connections rather than to a channel group: the whole
    /// point is that they are not in the channel yet.
    /// <para>
    /// Membership of the inviter is checked here, so a forged invite cannot be sent on behalf
    /// of a channel the caller has no part in. Accepting still goes through the ordinary
    /// join + token endpoints, which re-check everything — this only decides who sees a prompt.
    /// </para>
    /// </remarks>
    public async Task InviteToCall(Guid channelId, Guid inviteeUserId, string? eventTitle)
    {
        if (CurrentUserId() is not { } inviter) return;
        if (!await channelAccess.CanJoinAsync(channelId, inviter, Context.ConnectionAborted)) return;

        var connections = await presence.GetConnectionsAsync(inviteeUserId, Context.ConnectionAborted);
        if (connections.Count == 0) return;

        await Clients.Clients(connections).SendAsync(
            "callInviteReceived",
            new { channelId, byUserId = inviter, eventTitle });
    }

    private Guid? CurrentUserId()
    {
        var raw = Context.User?.FindFirstValue("uid") ?? Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(raw, out var id) ? id : null;
    }
}
