using System.Security.Claims;
using HUB.Realtime.WebApi.Calls.Contracts;
using HUB.Realtime.WebApi.Channels;
using HUB.Shared.Auth;
using Microsoft.Extensions.Options;

namespace HUB.Realtime.WebApi.Calls;

/// <summary>Endpoints for joining call rooms.</summary>
public static class CallEndpoints
{
    /// <summary>Maps POST /api/v1/calls/token.</summary>
    /// <param name="app">The application.</param>
    /// <returns>The same application, for chaining.</returns>
    public static WebApplication MapCallEndpoints(this WebApplication app)
    {
        app.MapPost("/api/v1/calls/token", async (
            CallTokenRequest request,
            HttpContext http,
            ICurrentUser currentUser,
            ICallTokenService tokens,
            IChannelAccessService access,
            IOptions<LiveKitOptions> options,
            CancellationToken ct) =>
        {
            if (currentUser.IdOrNull is not { } userId) return Results.Unauthorized();

            // The same check that guards the channel's message stream guards its call: being able to
            // read a channel is what entitles you to talk in it. Without this, a channel id would be
            // enough to join any call, because the SFU trusts whatever the token says.
            if (!await access.CanJoinAsync(request.ChannelId, userId, ct))
                return Results.Forbid();

            var room = CallRoomName.ForChannel(request.ChannelId);
            // The display name comes from the caller's own token, never from the request body:
            // otherwise anyone could join a room under someone else's name.
            var displayName = http.User.FindFirstValue("name")
                              ?? http.User.FindFirstValue(ClaimTypes.Name)
                              ?? "Someone";

            var token = tokens.CreateToken(room, userId, displayName);

            return Results.Ok(new CallTokenResponse(
                room, token, tokens.PublicUrl, options.Value.MaxParticipants));
        }).RequireAuthorization();

        return app;
    }
}
