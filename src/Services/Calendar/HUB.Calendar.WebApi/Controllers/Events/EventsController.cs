using HUB.Calendar.Application.Events.Commands.CreateEvent;
using HUB.Calendar.Application.Events.Commands.DeleteEvent;
using HUB.Calendar.Application.Events.Commands.UpdateEvent;
using HUB.Calendar.Application.Events.DTOs;
using HUB.Calendar.Application.Events.Queries.ListEvents;
using HUB.Calendar.WebApi.Controllers.Events.Requests;
using HUB.Shared.Auth;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace HUB.Calendar.WebApi.Controllers.Events;

/// <summary>Calendar event endpoints.</summary>
/// <param name="mediator">MediatR sender.</param>
/// <param name="currentUser">The authenticated user.</param>
[ApiController]
[Route("api/v1/calendar/events")]
[Authorize]
public sealed class EventsController(ISender mediator, ICurrentUser currentUser) : ControllerBase
{
    /// <summary>Lists the events visible to the caller that overlap a date range.</summary>
    /// <param name="workspaceId">Workspace to list within.</param>
    /// <param name="from">Range start (inclusive), UTC.</param>
    /// <param name="to">Range end (exclusive), UTC.</param>
    /// <param name="channelId">Optional: restrict to one channel's calendar.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>200 with the matching events, earliest first.</returns>
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<CalendarEventDto>>(StatusCodes.Status200OK)]
    public async Task<IActionResult> List(
        [FromQuery] Guid workspaceId,
        [FromQuery] DateTime from,
        [FromQuery] DateTime to,
        [FromQuery] Guid? channelId,
        CancellationToken ct)
    {
        var events = await mediator.Send(new ListEventsQuery(workspaceId, from, to, channelId, currentUser.Id), ct);
        return Ok(events);
    }

    /// <summary>Creates an event owned by the caller.</summary>
    /// <param name="request">Event details.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>201 with the created event.</returns>
    [HttpPost]
    [ProducesResponseType<CalendarEventDto>(StatusCodes.Status201Created)]
    public async Task<IActionResult> Create([FromBody] CreateEventRequest request, CancellationToken ct)
    {
        var dto = await mediator.Send(new CreateEventCommand(
            request.WorkspaceId, request.ChannelId, request.Title, request.Notes,
            request.StartsAtUtc, request.EndsAtUtc, request.IsAllDay, request.Color,
            request.ReminderMinutesBefore, currentUser.Id), ct);

        return StatusCode(StatusCodes.Status201Created, dto);
    }

    /// <summary>Updates an event the caller owns.</summary>
    /// <param name="id">Event id.</param>
    /// <param name="request">New details.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>200 with the updated event.</returns>
    [HttpPut("{id:guid}")]
    [ProducesResponseType<CalendarEventDto>(StatusCodes.Status200OK)]
    public async Task<IActionResult> Update(Guid id, [FromBody] UpdateEventRequest request, CancellationToken ct)
    {
        var dto = await mediator.Send(new UpdateEventCommand(
            id, request.Title, request.Notes, request.StartsAtUtc, request.EndsAtUtc,
            request.IsAllDay, request.Color, request.ReminderMinutesBefore, currentUser.Id), ct);

        return Ok(dto);
    }

    /// <summary>Deletes an event the caller owns.</summary>
    /// <param name="id">Event id.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>204 on success.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await mediator.Send(new DeleteEventCommand(id, currentUser.Id), ct);
        return NoContent();
    }
}
