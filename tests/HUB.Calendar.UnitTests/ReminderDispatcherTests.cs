using HUB.Calendar.Application.Common.Interfaces;
using HUB.Calendar.Domain.Entities;
using HUB.Calendar.Infrastructure.Reminders;
using HUB.Shared.Contracts;
using HUB.Shared.Contracts.Events;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using Shouldly;
using Xunit;

namespace HUB.Calendar.UnitTests;

/// <summary>
/// Covers <see cref="ReminderDispatcher"/>: which events a pass picks up, who it tells, and that it
/// tells them exactly once.
/// </summary>
/// <remarks>
/// This is the duplicate-reminder boundary. A pass claims each event before publishing, and the claim
/// commits in the same transaction as the outbox rows, so re-running a pass must produce nothing. A
/// regression here does not fail loudly — it just emails people twice.
/// </remarks>
public sealed class ReminderDispatcherTests
{
    private static readonly DateTime Now = new(2026, 11, 21, 9, 0, 0, DateTimeKind.Utc);

    private readonly List<IntegrationEvent> _published = [];
    private readonly IIntegrationEventPublisher _publisher = Substitute.For<IIntegrationEventPublisher>();

    public ReminderDispatcherTests()
    {
        _publisher
            .When(p => p.PublishAsync(Arg.Any<EventReminderDue>(), Arg.Any<CancellationToken>()))
            .Do(call => _published.Add(call.Arg<EventReminderDue>()));
    }

    private IEnumerable<EventReminderDue> Reminders => _published.OfType<EventReminderDue>();

    private ReminderDispatcher NewDispatcher(ICalendarDbContext db, IChannelAccess channels) =>
        new(db, channels, _publisher, NullLogger<ReminderDispatcher>.Instance);

    private static IChannelAccess ChannelWith(params Guid[] memberIds)
    {
        var access = Substitute.For<IChannelAccess>();
        access.MembersAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<Guid>>(memberIds));
        return access;
    }

    /// <summary>Builds an event whose reminder is already due at <see cref="Now"/>.</summary>
    private static CalendarEvent DueEvent(Guid ownerId, Guid? channelId = null, int reminderMinutes = 15) =>
        CalendarEvent.Create(
            Guid.NewGuid(), channelId, ownerId, "Sprint review", null,
            Now.AddMinutes(reminderMinutes), Now.AddMinutes(reminderMinutes + 60),
            false, null, reminderMinutes);

    [Fact]
    public async Task APersonalEventRemindsOnlyItsOwner()
    {
        var ownerId = Guid.NewGuid();
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(ownerId));
        await lease.Context.SaveChangesAsync();

        var published = await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default);

        published.ShouldBe(1);
        Reminders.Single().UserId.ShouldBe(ownerId);
    }

    [Fact]
    public async Task AChannelEventRemindsEveryMember()
    {
        var ownerId = Guid.NewGuid();
        var otherId = Guid.NewGuid();
        var channelId = Guid.NewGuid();

        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(ownerId, channelId));
        await lease.Context.SaveChangesAsync();

        var published = await NewDispatcher(lease.Context, ChannelWith(ownerId, otherId))
            .RunOnceAsync(Now, 200, default);

        published.ShouldBe(2);
        Reminders.Select(r => r.UserId).ShouldBe(new[] { ownerId, otherId }, ignoreOrder: true);
    }

    [Fact]
    public async Task AChannelEventStillRemindsTheOwnerWhenMembershipHasNotMirrored()
    {
        var ownerId = Guid.NewGuid();
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(ownerId, Guid.NewGuid()));
        await lease.Context.SaveChangesAsync();

        // Mirror is empty (channel predates this service). The person who set the reminder still gets it.
        var published = await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default);

        published.ShouldBe(1);
        Reminders.Single().UserId.ShouldBe(ownerId);
    }

    [Fact]
    public async Task ASecondPassPublishesNothing()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(Guid.NewGuid()));
        await lease.Context.SaveChangesAsync();

        var dispatcher = NewDispatcher(lease.Context, ChannelWith());
        await dispatcher.RunOnceAsync(Now, 200, default);
        _published.Clear();

        var second = await dispatcher.RunOnceAsync(Now.AddMinutes(1), 200, default);

        // Re-running a pass is exactly what happens after a retry; it must not remind anyone twice.
        second.ShouldBe(0);
        Reminders.ShouldBeEmpty();
    }

    [Fact]
    public async Task TheClaimIsPersistedNotJustTracked()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(Guid.NewGuid()));
        await lease.Context.SaveChangesAsync();

        await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default);

        // A fresh context proves the stamp committed, rather than living in one change tracker.
        await using var verify = lease.NewContext();
        (await verify.Events.SingleAsync()).ReminderSentAtUtc.ShouldNotBeNull();
    }

    [Fact]
    public async Task AnEventWhoseReminderIsNotYetDueIsLeftAlone()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(Guid.NewGuid(), reminderMinutes: 15));
        await lease.Context.SaveChangesAsync();

        // 20 minutes before the start: the 15-minute reminder is still 5 minutes away.
        var published = await NewDispatcher(lease.Context, ChannelWith())
            .RunOnceAsync(Now.AddMinutes(-5), 200, default);

        published.ShouldBe(0);
    }

    [Fact]
    public async Task AnEventWithoutAReminderIsNeverPickedUp()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(CalendarEvent.Create(
            Guid.NewGuid(), null, Guid.NewGuid(), "No reminder", null,
            Now.AddHours(1), Now.AddHours(2), false, null, reminderMinutesBefore: null));
        await lease.Context.SaveChangesAsync();

        (await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default)).ShouldBe(0);
    }

    [Fact]
    public async Task AReminderLongPastItsDueTimeIsClaimedButNotAnnounced()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(Guid.NewGuid(), reminderMinutes: 15));
        await lease.Context.SaveChangesAsync();

        // The service was down for hours; announcing a meeting already under way is noise.
        var published = await NewDispatcher(lease.Context, ChannelWith())
            .RunOnceAsync(Now.AddHours(2), 200, default);

        published.ShouldBe(0);

        // Claimed anyway, so later passes stop re-reading it.
        await using var verify = lease.NewContext();
        (await verify.Events.SingleAsync()).ReminderSentAtUtc.ShouldNotBeNull();
    }

    [Fact]
    public async Task AReminderDueAtTheStartTimeIsStillAnnounced()
    {
        var ownerId = Guid.NewGuid();
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(ownerId, reminderMinutes: 0));
        await lease.Context.SaveChangesAsync();

        // Regression (BUG-005): "At start time" means due == start, so a start-based cutoff discarded it
        // on every pass — the option could never deliver anything.
        var published = await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default);

        published.ShouldBe(1);
        Reminders.Single().UserId.ShouldBe(ownerId);
    }

    [Fact]
    public async Task AReminderIsStillAnnouncedAfterAShortScanDelay()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        lease.Context.Events.Add(DueEvent(Guid.NewGuid(), reminderMinutes: 0));
        await lease.Context.SaveChangesAsync();

        // A late scan (restart, slow pass) must not silently swallow the reminder.
        var published = await NewDispatcher(lease.Context, ChannelWith())
            .RunOnceAsync(Now.AddMinutes(2), 200, default);

        published.ShouldBe(1);
    }

    [Fact]
    public async Task TheLatenessCutoffIsMeasuredFromTheDueTimeNotTheEventStart()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        // Due an hour before the start, and the scan runs 30 minutes after it fell due: late by 30
        // minutes against the due time, but still half an hour BEFORE the event starts. A start-based
        // cutoff would wrongly send this; a due-time cutoff correctly skips it.
        lease.Context.Events.Add(DueEvent(Guid.NewGuid(), reminderMinutes: 60));
        await lease.Context.SaveChangesAsync();

        var published = await NewDispatcher(lease.Context, ChannelWith())
            .RunOnceAsync(Now.AddMinutes(30), 200, default);

        published.ShouldBe(0);
    }

    [Fact]
    public async Task TheBatchSizeCapsOnePass()
    {
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        for (var i = 0; i < 5; i++) lease.Context.Events.Add(DueEvent(Guid.NewGuid()));
        await lease.Context.SaveChangesAsync();

        var published = await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 2, default);

        published.ShouldBe(2);
    }

    [Fact]
    public async Task ThePublishedReminderCarriesTheEventDetails()
    {
        var ownerId = Guid.NewGuid();
        await using var lease = await CalendarDbContextFactory.CreateAsync();
        var e = DueEvent(ownerId);
        lease.Context.Events.Add(e);
        await lease.Context.SaveChangesAsync();

        await NewDispatcher(lease.Context, ChannelWith()).RunOnceAsync(Now, 200, default);

        var reminder = Reminders.Single();
        reminder.CalendarEventId.ShouldBe(e.Id);
        reminder.Title.ShouldBe("Sprint review");
        reminder.StartsAtUtc.ShouldBe(e.StartsAtUtc);
        reminder.ChannelId.ShouldBeNull();
    }
}
