using HUB.Calendar.Application.Events.DTOs;
using MediatR;

namespace HUB.Calendar.Application.Events.Commands.CreateEvent;

/// <summary>Creates a calendar event owned by the calling user.</summary>
/// <param name="WorkspaceId">Owning workspace.</param>
/// <param name="ChannelId">Channel to attach it to, or null for a personal event.</param>
/// <param name="Title">Title.</param>
/// <param name="Notes">Optional notes.</param>
/// <param name="StartsAtUtc">UTC start.</param>
/// <param name="EndsAtUtc">UTC end.</param>
/// <param name="IsAllDay">True for a whole-day event.</param>
/// <param name="Color">Optional colour token.</param>
/// <param name="ReminderMinutesBefore">Reminder lead time in minutes, or null for none.</param>
/// <param name="OwnerId">The authenticated user creating it.</param>
public sealed record CreateEventCommand(
    Guid WorkspaceId,
    Guid? ChannelId,
    string Title,
    string? Notes,
    DateTime StartsAtUtc,
    DateTime EndsAtUtc,
    bool IsAllDay,
    string? Color,
    int? ReminderMinutesBefore,
    Guid OwnerId) : IRequest<CalendarEventDto>;
