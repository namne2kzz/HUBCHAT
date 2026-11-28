using HUB.Chat.Application.Messages.Queries.SearchWorkspaceMessages;
using HUB.Chat.Domain.Entities;
using HUB.Chat.Domain.Enums;
using HUB.TestKit.Db;
using Shouldly;
using Xunit;

namespace HUB.Chat.Application.UnitTests.Messages;

/// <summary>
/// Covers <c>SearchWorkspaceMessagesHandler</c>: search across every channel the caller may read.
/// </summary>
/// <remarks>
/// The point of these tests is the <b>authorisation</b> boundary, which is provider-independent and so
/// is proven here rather than only in integration: a private channel the caller is not in must never
/// contribute a result, however the text happens to match.
///
/// Text matching itself runs through the SQLite fallback in <c>ChatDbContext.SearchByBody</c> (LIKE),
/// not the production <c>websearch_to_tsquery</c>. Relevance ordering is therefore NOT exercised here —
/// the fallback orders by recency — and belongs in HUB.Chat.IntegrationTests.
/// </remarks>
public sealed class SearchWorkspaceMessagesHandlerTests
{
    private static readonly CancellationToken Ct = CancellationToken.None;

    /// <summary>Adds a channel of the given type with one message, owned by <paramref name="owner"/>.</summary>
    private static Channel AddChannel(
        ChatDbContextLease lease, Guid workspaceId, string name, ChannelType type, Guid owner, string body)
    {
        var channel = Channel.Create(workspaceId, name, type, owner);
        lease.Context.Channels.Add(channel);
        lease.Context.Messages.Add(Message.Post(channel.Id, owner, body, MessageFormat.Plain));
        return channel;
    }

    [Fact]
    public async Task FindsMatchesAcrossEveryReadableChannel()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        AddChannel(lease, ws, "general", ChannelType.Public, me, "release is ready");
        AddChannel(lease, ws, "random", ChannelType.Public, me, "release party");
        AddChannel(lease, ws, "offtopic", ChannelType.Public, me, "lunch");
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me), Ct);

        results.Select(m => m.Body).ShouldBe(["release is ready", "release party"], ignoreOrder: true);
    }

    [Fact]
    public async Task APrivateChannelTheUserIsNotInNeverContributesResults()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        var someoneElse = Guid.NewGuid();
        AddChannel(lease, ws, "secret", ChannelType.Private, someoneElse, "release plan is classified");
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task APrivateChannelTheUserIsInDoesContributeResults()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        var owner = Guid.NewGuid();
        var channel = AddChannel(lease, ws, "secret", ChannelType.Private, owner, "release plan");
        channel.AddMember(me, ChannelMemberRole.Member);
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me), Ct);

        results.Select(m => m.Body).ShouldBe(["release plan"]);
    }

    [Fact]
    public async Task ADmIsOnlySearchableByItsParticipants()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var outsider = Guid.NewGuid();
        AddChannel(lease, ws, "dm", ChannelType.Dm, Guid.NewGuid(), "release gossip");
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", outsider), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task AnotherWorkspaceIsOutOfScope()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var mine = Guid.NewGuid();
        var theirs = Guid.NewGuid();
        var me = Guid.NewGuid();
        AddChannel(lease, theirs, "general", ChannelType.Public, me, "release elsewhere");
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(mine, "release", me), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task ArchivedChannelsAreExcluded()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        var channel = AddChannel(lease, ws, "old", ChannelType.Public, me, "release notes");
        channel.Archive().ShouldBeTrue();
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task DeletedMessagesAreNotSearchable()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        AddChannel(lease, ws, "general", ChannelType.Public, me, "release secret");
        await lease.Context.SaveChangesAsync(Ct);
        lease.Context.Messages.First().SoftDelete();
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task ABlankTermReturnsNothing()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        AddChannel(lease, ws, "general", ChannelType.Public, me, "anything");
        await lease.Context.SaveChangesAsync(Ct);

        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "   ", me), Ct);

        results.ShouldBeEmpty();
    }

    [Fact]
    public async Task TheLimitIsClamped()
    {
        await using var lease = await ChatDbContextFactory.CreateAsync();
        var ws = Guid.NewGuid();
        var me = Guid.NewGuid();
        var channel = Channel.Create(ws, "general", ChannelType.Public, me);
        lease.Context.Channels.Add(channel);
        for (var i = 0; i < 5; i++)
            lease.Context.Messages.Add(Message.Post(channel.Id, me, $"release {i}", MessageFormat.Plain));
        await lease.Context.SaveChangesAsync(Ct);

        // 0 would be a silent "return nothing"; clamping to 1 keeps a bad caller from looking like an
        // empty result set.
        var results = await new SearchWorkspaceMessagesHandler(lease.Context)
            .Handle(new SearchWorkspaceMessagesQuery(ws, "release", me, Limit: 0), Ct);

        results.Count.ShouldBe(1);
    }
}
