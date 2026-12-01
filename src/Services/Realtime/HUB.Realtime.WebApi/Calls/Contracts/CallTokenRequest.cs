namespace HUB.Realtime.WebApi.Calls.Contracts;

/// <summary>Body of POST /api/v1/calls/token.</summary>
/// <param name="ChannelId">Channel whose call room is being joined.</param>
public sealed record CallTokenRequest(Guid ChannelId);
