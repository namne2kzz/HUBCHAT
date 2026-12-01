using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace HUB.Realtime.WebApi.Calls;

/// <summary>
/// Mints LiveKit access tokens: ordinary JWTs signed with the SFU's shared secret, carrying a
/// <c>video</c> grant that states exactly what the bearer may do.
/// </summary>
/// <param name="options">SFU connection details.</param>
public sealed class LiveKitTokenService(IOptions<LiveKitOptions> options) : ICallTokenService
{
    private readonly LiveKitOptions opts = options.Value;

    /// <inheritdoc />
    public string PublicUrl => this.opts.PublicUrl;

    /// <inheritdoc />
    public string CreateToken(string roomName, Guid userId, string displayName, bool canPublish = true)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(roomName);

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(this.opts.ApiSecret));
        var now = DateTimeOffset.UtcNow;

        // The grant is the authorisation, not a hint: the SFU reads these flags and nothing the
        // client sends can widen them. roomJoin is scoped to this one room, and roomCreate is
        // absent so a token cannot be used to spin up arbitrary rooms.
        var grant = new
        {
            room = roomName,
            roomJoin = true,
            canPublish,
            canSubscribe = true,
            // Chat and state sync inside the room (mute signals, raised hands) ride this channel.
            canPublishData = true,
        };

        var token = new JwtSecurityToken(
            issuer: this.opts.ApiKey,
            claims:
            [
                // LiveKit keys the participant on `sub`; this is what other members see as the identity.
                new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()),
                new Claim("name", displayName),
                new Claim("video", JsonSerializer.Serialize(grant), JsonClaimValueTypes.Json),
            ],
            notBefore: now.UtcDateTime,
            expires: now.AddMinutes(this.opts.TokenLifetimeMinutes).UtcDateTime,
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
