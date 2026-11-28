using HUB.Calendar.Application.Events.DTOs;
using MediatR;

namespace HUB.Calendar.Application.Events.Commands.UpdateEvent;

/// <summary>Updates an event the caller owns.</summary>
/// <param name="Id">Event id.</param>
/// <param name="Title">New title.</param>
/// <param name="Notes">New notes.</param>
/// <param name="StartsAtUtc">New UTC start.</param>
/// <param name="EndsAtUtc">New UTC end.</param>
/// <param name="IsAllDay">New all-day flag.</param>
/// <param name="Color">New colour token.</param>
/// <param name="ReminderMinutesBefore">New reminder lead time, or null for none.</param>
/// <param name="UserId">The authenticated caller.</param>
public sealed record UpdateEventCommand(
    Guid Id,
    string Title,
    string? Notes,
    DateTime StartsAtUtc,
    DateTime EndsAtUtc,
    bool IsAllDay,
    string? Color,
    int? ReminderMinutesBefore,
    Guid UserId) : IRequest<CalendarEventDto>;
