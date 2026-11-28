namespace HUB.Calendar.Application.Events.DTOs;

/// <summary>An event as the calendar UI renders it.</summary>
/// <param name="Id">Event id.</param>
/// <param name="WorkspaceId">Owning workspace.</param>
/// <param name="ChannelId">Channel it belongs to; null for a personal event.</param>
/// <param name="OwnerId">Creator.</param>
/// <param name="Title">Title.</param>
/// <param name="Notes">Notes, if any.</param>
/// <param name="StartsAtUtc">UTC start.</param>
/// <param name="EndsAtUtc">UTC end.</param>
/// <param name="IsAllDay">Whether it covers whole days.</param>
/// <param name="Color">Colour token, if any.</param>
/// <param name="ReminderMinutesBefore">Reminder lead time in minutes; null for no reminder.</param>
/// <param name="CanEdit">Whether the caller may change or delete it (they own it).</param>
public sealed record CalendarEventDto(
    Guid Id,
    Guid WorkspaceId,
    Guid? ChannelId,
    Guid OwnerId,
    string Title,
    string? Notes,
    DateTime StartsAtUtc,
    DateTime EndsAtUtc,
    bool IsAllDay,
    string? Color,
    int? ReminderMinutesBefore,
    bool CanEdit);
