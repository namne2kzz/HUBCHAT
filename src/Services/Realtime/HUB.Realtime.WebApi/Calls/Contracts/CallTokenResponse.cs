namespace HUB.Realtime.WebApi.Calls.Contracts;

/// <summary>Everything the browser needs to join a call room.</summary>
/// <param name="Room">SFU room name.</param>
/// <param name="Token">Access token scoped to that room and this user.</param>
/// <param name="ServerUrl">WebSocket URL of the SFU; the browser connects to it directly.</param>
/// <param name="MaxParticipants">Room capacity, so the UI can say why a join was refused.</param>
public sealed record CallTokenResponse(string Room, string Token, string ServerUrl, int MaxParticipants);
