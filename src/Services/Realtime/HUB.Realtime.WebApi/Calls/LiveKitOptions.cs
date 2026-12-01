using System.ComponentModel.DataAnnotations;

namespace HUB.Realtime.WebApi.Calls;

/// <summary>Connection details for the SFU that carries call media.</summary>
public sealed class LiveKitOptions
{
    /// <summary>Configuration section these options bind to.</summary>
    public const string SectionName = "LiveKit";

    /// <summary>API key identifying this service to the SFU.</summary>
    [Required(AllowEmptyStrings = false)]
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>
    /// Shared secret the SFU verifies access tokens with.
    /// </summary>
    /// <remarks>
    /// This is NOT the HUB JWT secret. Anyone holding it can mint a token for any room, so it never
    /// reaches the browser — the client only ever receives a signed, room-scoped token from
    /// <c>/api/v1/calls/token</c>.
    /// </remarks>
    [Required(AllowEmptyStrings = false)]
    [MinLength(32, ErrorMessage = "LiveKit:ApiSecret must be at least 32 characters.")]
    public string ApiSecret { get; set; } = string.Empty;

    /// <summary>
    /// WebSocket URL the browser connects to, e.g. <c>wss://calls.example.com</c>.
    /// </summary>
    /// <remarks>
    /// Served to the client rather than compiled in, so the SFU can move between environments without
    /// a frontend rebuild. Media does not pass through the API gateway: the browser reaches the SFU
    /// directly, which is why this must be an address clients can resolve.
    /// </remarks>
    [Required(AllowEmptyStrings = false)]
    public string PublicUrl { get; set; } = string.Empty;

    /// <summary>
    /// How long a freshly minted access token stays valid, in minutes.
    /// </summary>
    /// <remarks>
    /// This bounds the time between asking to join and connecting, not the call: the SFU keeps a
    /// session alive once joined. Short enough that a leaked token is near-useless, long enough to
    /// survive a slow pre-join screen.
    /// </remarks>
    [Range(1, 60)]
    public int TokenLifetimeMinutes { get; set; } = 10;

    /// <summary>
    /// Maximum participants admitted to one room.
    /// </summary>
    /// <remarks>
    /// Enforced in the token so a client cannot raise it. Audio-only rooms are cheap, but an
    /// unbounded room is a way to exhaust the SFU.
    /// </remarks>
    [Range(2, 100)]
    public int MaxParticipants { get; set; } = 20;
}
