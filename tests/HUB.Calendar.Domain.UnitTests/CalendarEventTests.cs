using HUB.Calendar.Domain.Common;
using HUB.Calendar.Domain.Entities;
using Shouldly;
using Xunit;

namespace HUB.Calendar.Domain.UnitTests;

/// <summary>
/// Covers <c>CalendarEvent</c>: its creation guards, all-day normalisation, the derived reminder due
/// time, and the claim-once reminder stamp.
/// </summary>
/// <remarks>
/// <c>MarkReminderSent</c> is the whole anti-duplicate mechanism, not bookkeeping: it is the only thing
/// stopping two scanner instances — or a replayed pass — from reminding the same person twice. It must
/// return true exactly once in the life of an event, and only when a reminder was actually asked for.
/// </remarks>
public sealed class CalendarEventTests
{
    private static readonly DateTime Start = new(2026, 11, 21, 9, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime End   = new(2026, 11, 21, 10, 0, 0, DateTimeKind.Utc);

    private static CalendarEvent NewEvent(
        Guid? channelId = null,
        bool isAllDay = false,
        int? reminder = 15,
        DateTime? start = null,
        DateTime? end = null) =>
        CalendarEvent.Create(
            Guid.NewGuid(), channelId, Guid.NewGuid(), "Sprint review", "bring notes",
            start ?? Start, end ?? End, isAllDay, "blue", reminder);

    // ── Creation guards ─────────────────────────────────────────────────────

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void ATitleIsRequired(string title)
    {
        Should.Throw<DomainException>(() => CalendarEvent.Create(
                Guid.NewGuid(), null, Guid.NewGuid(), title, null, Start, End, false, null, null))
            .Message.ShouldContain("Title is required");
    }

    [Fact]
    public void ATitleIsTrimmed()
    {
        var e = CalendarEvent.Create(
            Guid.NewGuid(), null, Guid.NewGuid(), "  Standup  ", null, Start, End, false, null, null);
        e.Title.ShouldBe("Standup");
    }

    [Fact]
    public void ATitleCannotExceedTheMaximumLength()
    {
        var tooLong = new string('x', CalendarEvent.MaxTitleLength + 1);
        Should.Throw<DomainException>(() => CalendarEvent.Create(
            Guid.NewGuid(), null, Guid.NewGuid(), tooLong, null, Start, End, false, null, null));
    }

    [Fact]
    public void BlankNotesBecomeNullRatherThanAnEmptyString()
    {
        var e = CalendarEvent.Create(
            Guid.NewGuid(), null, Guid.NewGuid(), "Standup", "   ", Start, End, false, null, null);
        e.Notes.ShouldBeNull();
    }

    [Fact]
    public void AWorkspaceIsRequired()
    {
        Should.Throw<DomainException>(() => CalendarEvent.Create(
                Guid.Empty, null, Guid.NewGuid(), "Standup", null, Start, End, false, null, null))
            .Message.ShouldContain("Workspace is required");
    }

    [Fact]
    public void AnOwnerIsRequired()
    {
        Should.Throw<DomainException>(() => CalendarEvent.Create(
                Guid.NewGuid(), null, Guid.Empty, "Standup", null, Start, End, false, null, null))
            .Message.ShouldContain("Owner is required");
    }

    // ── Time span ───────────────────────────────────────────────────────────

    [Fact]
    public void ATimedEventMustEndAfterItStarts()
    {
        Should.Throw<DomainException>(() => NewEvent(start: End, end: Start))
            .Message.ShouldContain("End must be after the start");
    }

    [Fact]
    public void ATimedEventCannotBeInstantaneous()
    {
        Should.Throw<DomainException>(() => NewEvent(start: Start, end: Start));
    }

    [Fact]
    public void AnAllDayEventSnapsBothEndsToMidnight()
    {
        var e = NewEvent(isAllDay: true, start: Start, end: End);

        e.StartsAtUtc.TimeOfDay.ShouldBe(TimeSpan.Zero);
        e.EndsAtUtc.TimeOfDay.ShouldBe(TimeSpan.Zero);
    }

    [Fact]
    public void AnAllDayEventCoversAtLeastOneWholeDay()
    {
        // Same day in and out: an exclusive end equal to the start would cover nothing at all.
        var e = NewEvent(isAllDay: true, start: Start, end: Start);
        (e.EndsAtUtc - e.StartsAtUtc).ShouldBe(TimeSpan.FromDays(1));
    }

    [Fact]
    public void AnUnspecifiedKindIsReadAsUtcNotShiftedByTheServerZone()
    {
        var unspecified = new DateTime(2026, 11, 21, 9, 0, 0, DateTimeKind.Unspecified);
        var e = NewEvent(start: unspecified, end: unspecified.AddHours(1));

        // Shifting by the host's zone would silently move every event when the server is reconfigured.
        e.StartsAtUtc.Hour.ShouldBe(9);
    }

    // ── Reminder lead time ──────────────────────────────────────────────────

    [Fact]
    public void AReminderCannotBeNegative()
    {
        Should.Throw<DomainException>(() => NewEvent(reminder: -1));
    }

    [Fact]
    public void AReminderCannotBeMoreThanSevenDaysAhead()
    {
        Should.Throw<DomainException>(() => NewEvent(reminder: CalendarEvent.MaxReminderMinutes + 1));
    }

    [Fact]
    public void AReminderOfZeroMeansAtTheStartTime()
    {
        var e = NewEvent(reminder: 0);
        e.ReminderDueAtUtc.ShouldBe(e.StartsAtUtc);
    }

    [Fact]
    public void TheDueTimeIsTheStartMinusTheLeadTime()
    {
        var e = NewEvent(reminder: 15);
        e.ReminderDueAtUtc.ShouldBe(Start.AddMinutes(-15));
    }

    [Fact]
    public void NoReminderLeavesNoDueTime()
    {
        var e = NewEvent(reminder: null);
        e.ReminderDueAtUtc.ShouldBeNull();
    }

    // ── Claim-once reminder ─────────────────────────────────────────────────

    [Fact]
    public void TheFirstClaimSucceedsAndStampsTheSendTime()
    {
        var e = NewEvent();

        e.MarkReminderSent().ShouldBeTrue();
        e.ReminderSentAtUtc.ShouldNotBeNull();
    }

    [Fact]
    public void ASecondClaimIsRefused()
    {
        var e = NewEvent();
        e.MarkReminderSent();

        // The caller publishes only on true, so a replayed pass must not announce the event again.
        e.MarkReminderSent().ShouldBeFalse();
    }

    [Fact]
    public void AnEventWithoutAReminderCannotBeClaimed()
    {
        var e = NewEvent(reminder: null);
        e.MarkReminderSent().ShouldBeFalse();
    }

    // ── Update ──────────────────────────────────────────────────────────────

    [Fact]
    public void MovingTheStartReArmsAnAlreadySentReminder()
    {
        var e = NewEvent();
        e.MarkReminderSent();

        e.Update("Sprint review", null, Start.AddHours(3), End.AddHours(3), false, null, 15);

        // A moved event must be announced again at its new time, not stay silent.
        e.ReminderSentAtUtc.ShouldBeNull();
        e.MarkReminderSent().ShouldBeTrue();
    }

    [Fact]
    public void ChangingTheLeadTimeReArmsAnAlreadySentReminder()
    {
        var e = NewEvent(reminder: 15);
        e.MarkReminderSent();

        e.Update("Sprint review", null, Start, End, false, null, 60);

        e.ReminderSentAtUtc.ShouldBeNull();
        e.ReminderDueAtUtc.ShouldBe(Start.AddMinutes(-60));
    }

    [Fact]
    public void EditingOnlyTheTitleDoesNotResendTheReminder()
    {
        var e = NewEvent();
        e.MarkReminderSent();

        e.Update("Renamed", "new notes", Start, End, false, "red", 15);

        // Fixing a typo is not a reschedule; re-announcing it would be spam.
        e.ReminderSentAtUtc.ShouldNotBeNull();
        e.MarkReminderSent().ShouldBeFalse();
    }

    [Fact]
    public void AnUpdateStillEnforcesTheSpanInvariant()
    {
        var e = NewEvent();
        Should.Throw<DomainException>(() => e.Update("Standup", null, End, Start, false, null, null));
    }

    [Fact]
    public void AnUpdateStampsTheChangeTime()
    {
        var e = NewEvent();
        e.UpdatedAt.ShouldBeNull();

        e.Update("Renamed", null, Start, End, false, null, 15);

        e.UpdatedAt.ShouldNotBeNull();
    }

    // ── Ownership ───────────────────────────────────────────────────────────

    [Fact]
    public void OnlyTheOwnerIsRecognisedAsOwning()
    {
        var ownerId = Guid.NewGuid();
        var e = CalendarEvent.Create(
            Guid.NewGuid(), null, ownerId, "Standup", null, Start, End, false, null, null);

        e.IsOwnedBy(ownerId).ShouldBeTrue();
        e.IsOwnedBy(Guid.NewGuid()).ShouldBeFalse();
    }
}
