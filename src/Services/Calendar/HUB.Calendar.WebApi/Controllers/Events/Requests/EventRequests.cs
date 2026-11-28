namespace HUB.Calendar.WebApi.Controllers.Events.Requests;

/// <summary>Body for creating a calendar event.</summary>
/// <param name="WorkspaceId">Owning workspace.</param>
/// <param name="ChannelId">Channel to attach it to, or null for a personal event.</param>
/// <param name="Title">Title.</param>
/// <param name="Notes">Optional notes.</param>
/// <param name="StartsAtUtc">UTC start.</param>
/// <param name="EndsAtUtc">UTC end.</param>
/// <param name="IsAllDay">True for a whole-day event.</param>
/// <param name="Color">Optional colour token.</param>
/// <param name="ReminderMinutesBefore">Reminder lead time in minutes, or null for none.</param>
public sealed record CreateEventRequest(
    Guid WorkspaceId,
    Guid? ChannelId,
    string Title,
    string? Notes,
    DateTime StartsAtUtc,
    DateTime EndsAtUtc,
    bool IsAllDay,
    string? Color,
    int? ReminderMinutesBefore);

/// <summary>Body for updating a calendar event.</summary>
/// <param name="Title">New title.</param>
/// <param name="Notes">New notes.</param>
/// <param name="StartsAtUtc">New UTC start.</param>
/// <param name="EndsAtUtc">New UTC end.</param>
/// <param name="IsAllDay">New all-day flag.</param>
/// <param name="Color">New colour token.</param>
/// <param name="ReminderMinutesBefore">New reminder lead time, or null for none.</param>
public sealed record UpdateEventRequest(
    string Title,
    string? Notes,
    DateTime StartsAtUtc,
    DateTime EndsAtUtc,
    bool IsAllDay,
    string? Color,
    int? ReminderMinutesBefore);
