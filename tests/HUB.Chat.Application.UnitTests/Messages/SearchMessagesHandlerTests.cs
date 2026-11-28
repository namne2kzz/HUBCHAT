using HUB.Chat.Application.Common.Exceptions;
using HUB.Chat.Application.Messages.Queries.SearchMessages;
using HUB.Chat.Domain.Entities;
using HUB.Chat.Domain.Enums;
using HUB.TestKit.Db;
using Shouldly;
using Xunit;

namespace HUB.Chat.Application.UnitTests.Messages;

/// <summary>
/// Covers <c>SearchMessagesHandler</c> (CF-8): case-insensitive, full-history, read-access-gated search
/// within a channel.
/// </summary>
/// <remarks>
/// <b>These tests exercise the SQLite fallback, not the production predicate.</b> Production uses
/// PostgreSQL full-text search (<c>websearch_to_tsquery</c> over a GIN index); <c>ChatDbContext.SearchByBody</c>
/// falls back to a LIKE substring match on any other provider, because Npgsql's FTS functions have no
/// SQLite translation.
///
/// The two behaviours genuinely differ, and the tests below that turn on it are marked:
/// substring matching ("deploy" finding "deploying") is a SQLite-only property — the 'simple' text
/// search configuration does no stemming, so PostgreSQL matches whole lexemes. Anything that depends on
/// real ranking, real matching or the GIN index belongs in HUB.Chat.IntegrationTests.
///
/// What these still prove, and why they are worth keeping: access gating, the blank-term rule, deleted
/// messages staying out, and the filter combinations — all handler logic, all provider-independent.
/// </remarks>
public sealed class SearchMessagesHandlerTests
{
    private static readonly CancellationToken Ct = CancellationToken.None;

    private static async Task<(ChatDbContextLease Lease, Channel Channel, Guid Member)> SeedAsync(
        IEnumerable<string> bodies, ChannelType type = ChannelType.Public)
    {
        var lease = await ChatDbContextFactory.CreateAsync();
        var member = Guid.NewGuid();
        var channel = Channel.Create(Guid.NewGuid(), "General", type, member);
        lease.Context.Channels.Add(channel);
        foreach (var b in bodies)
            lease.Context.Messages.Add(Message.Post(channel.Id, member, b, MessageFormat.Plain));
        await lease.Context.SaveChangesAsync(Ct);
        return (lease, channel, member);
    }

    /// <remarks>
    /// SQLite fallback only: "deploy" matches "deploying" because LIKE is a substring match. Under
    /// PostgreSQL's 'simple' configuration there is no stemming, so this prefix would NOT match.
    /// </remarks>
    [Fact]
    public async Task FindsMessagesContainingTheTerm_CaseInsensitive()
    {
        var (lease, channel, member) = await SeedAsync(["Deploy is DONE", "lunch?", "deploying now"]);
        await using var _ = lease;

        var results = await new SearchMessagesHandler(lease.Context)
            .Handle(new SearchMessagesQuery(channel.Id, "deploy", member), Ct);

        results.Select(m => m.Body).ShouldBe(["deploying now", "Deploy is DONE"], ignoreOrder: true);
    }

    [Fact]
    public async Task ABlankTermReturnsNothing()
    {
        var (lease, channel, member) = await SeedAsync(["anything"]);
        await using var _ = lease;

        (await new SearchMessagesHandler(lease.Context).Handle(new SearchMessagesQuery(channel.Id, "   ", member), Ct))
            .ShouldBeEmpty();
    }

    [Fact]
    public async Task DeletedMessagesAreNotSearchable()
    {
        var (lease, channel, member) = await SeedAsync(["secret plan"]);
        await using var _ = lease;
        var msg = await System.Threading.Tasks.Task.FromResult(lease.Context.Messages.First());
        msg.SoftDelete();
        await lease.Context.SaveChangesAsync(Ct);

        (await new SearchMessagesHandler(lease.Context).Handle(new SearchMessagesQuery(channel.Id, "secret", member), Ct))
            .ShouldBeEmpty();
    }

    [Fact]
    public async Task ANonMemberCannotSearchAPrivateChannel()
    {
        var (lease, channel, _) = await SeedAsync(["classified"], ChannelType.Private);
        await using var _d = lease;

        await Should.ThrowAsync<ForbiddenException>(() => new SearchMessagesHandler(lease.Context)
            .Handle(new SearchMessagesQuery(channel.Id, "classified", Guid.NewGuid()), Ct));
    }

    /// <remarks>
    /// SQLite fallback only: guards the LIKE escaping in that branch. The production path parses the
    /// term with websearch_to_tsquery, where '%' is not a wildcard and needs no escaping.
    /// </remarks>
    [Fact]
    public async Task WildcardCharactersInTheTermAreTakenLiterally()
    {
        var (lease, channel, member) = await SeedAsync(["100% done", "100 and more"]);
        await using var _ = lease;

        // "100%" must match the literal "100%" line, not "100<anything>" — otherwise escaping is broken.
        var results = await new SearchMessagesHandler(lease.Context)
            .Handle(new SearchMessagesQuery(channel.Id, "100%", member), Ct);

        results.Select(m => m.Body).ShouldBe(["100% done"]);
    }
}
