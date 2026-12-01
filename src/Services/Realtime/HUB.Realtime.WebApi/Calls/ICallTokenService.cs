namespace HUB.Realtime.WebApi.Calls;

/// <summary>Mints room-scoped access tokens for the SFU.</summary>
public interface ICallTokenService
{
    /// <summary>Creates an access token admitting one user to one room.</summary>
    /// <param name="roomName">Room the token is valid for.</param>
    /// <param name="userId">The user being admitted; becomes the SFU participant identity.</param>
    /// <param name="displayName">Name other participants see.</param>
    /// <param name="canPublish">False for a listen-only participant.</param>
    /// <returns>A signed token, valid for the configured lifetime.</returns>
    string CreateToken(string roomName, Guid userId, string displayName, bool canPublish = true);

    /// <summary>The SFU URL browsers connect to.</summary>
    string PublicUrl { get; }
}
