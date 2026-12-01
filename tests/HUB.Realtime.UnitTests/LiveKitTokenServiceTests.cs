using System.IdentityModel.Tokens.Jwt;
using System.Text.Json;
using HUB.Realtime.WebApi.Calls;
using Microsoft.Extensions.Options;
using Shouldly;
using Xunit;

namespace HUB.Realtime.UnitTests;

/// <summary>
/// The SFU trusts this token completely: whatever the grant says, it allows. So the properties
/// worth pinning are the ones that stop a token being useful anywhere other than where it was
/// issued — one room, one identity, a short life.
/// </summary>
public sealed class LiveKitTokenServiceTests
{
    private const string Secret = "unit-test-livekit-secret-at-least-32-chars";
    private static readonly Guid User = Guid.Parse("11111111-2222-3333-4444-555555555555");

    private static LiveKitTokenService Create(int lifetimeMinutes = 10) =>
        new(Options.Create(new LiveKitOptions
        {
            ApiKey = "test-key",
            ApiSecret = Secret,
            PublicUrl = "wss://calls.example.com",
            TokenLifetimeMinutes = lifetimeMinutes,
        }));

    private static JwtSecurityToken Decode(string token) => new JwtSecurityTokenHandler().ReadJwtToken(token);

    private static JsonElement Grant(string token) =>
        JsonDocument.Parse(Decode(token).Claims.First(c => c.Type == "video").Value).RootElement;

    [Fact]
    public void TheGrantIsScopedToOneRoom()
    {
        var token = Create().CreateToken("channel-abc", User, "Alice");

        // A token valid for every room would make the membership check pointless: one join
        // anywhere would open every call in the workspace.
        Grant(token).GetProperty("room").GetString().ShouldBe("channel-abc");
        Grant(token).GetProperty("roomJoin").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public void TheTokenCannotCreateArbitraryRooms()
    {
        var grant = Grant(Create().CreateToken("channel-abc", User, "Alice"));

        // roomCreate would let a holder spin up rooms the server never authorised.
        grant.TryGetProperty("roomCreate", out _).ShouldBeFalse();
    }

    [Fact]
    public void TheParticipantIdentityIsTheHubUserId()
    {
        var token = Create().CreateToken("channel-abc", User, "Alice");

        // Other participants are identified by this; if it came from the request body, anyone
        // could appear in a room as someone else.
        Decode(token).Claims.First(c => c.Type == JwtRegisteredClaimNames.Sub).Value
            .ShouldBe(User.ToString());
    }

    [Fact]
    public void AListenerCannotPublish()
    {
        var token = Create().CreateToken("channel-abc", User, "Alice", canPublish: false);

        Grant(token).GetProperty("canPublish").GetBoolean().ShouldBeFalse();
        // Still subscribes: a listener attends, they just do not speak.
        Grant(token).GetProperty("canSubscribe").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public void TheTokenExpires()
    {
        var token = Decode(Create(lifetimeMinutes: 5).CreateToken("channel-abc", User, "Alice"));

        var life = token.ValidTo - token.ValidFrom;
        life.ShouldBe(TimeSpan.FromMinutes(5), TimeSpan.FromSeconds(5));
    }

    [Fact]
    public void TheTokenIsSignedWithTheSfuSecretNotTheHubOne()
    {
        var token = Decode(Create().CreateToken("channel-abc", User, "Alice"));

        token.SignatureAlgorithm.ShouldBe("HS256");
        // The issuer is the LiveKit API key: this is how the SFU knows which secret to verify with.
        token.Issuer.ShouldBe("test-key");
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void ABlankRoomIsRefused(string room)
    {
        // An empty room name in a grant is accepted by LiveKit as "any room".
        Should.Throw<ArgumentException>(() => Create().CreateToken(room, User, "Alice"));
    }

    [Fact]
    public void ThePublicUrlIsServedFromConfiguration()
    {
        // Clients get this from the server so the SFU can move without a frontend rebuild.
        Create().PublicUrl.ShouldBe("wss://calls.example.com");
    }
}
