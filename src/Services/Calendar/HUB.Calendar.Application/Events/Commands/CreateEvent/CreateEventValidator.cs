using FluentValidation;
using HUB.Calendar.Domain.Entities;

namespace HUB.Calendar.Application.Events.Commands.CreateEvent;

/// <summary>Validates <see cref="CreateEventCommand"/> shape before the domain sees it.</summary>
public sealed class CreateEventValidator : AbstractValidator<CreateEventCommand>
{
    /// <summary>Sets up the rules.</summary>
    public CreateEventValidator()
    {
        RuleFor(x => x.WorkspaceId).NotEmpty();
        RuleFor(x => x.OwnerId).NotEmpty();
        RuleFor(x => x.Title).NotEmpty().MaximumLength(CalendarEvent.MaxTitleLength);
        RuleFor(x => x.Notes).MaximumLength(CalendarEvent.MaxNotesLength);
        RuleFor(x => x.ReminderMinutesBefore)
            .InclusiveBetween(0, CalendarEvent.MaxReminderMinutes)
            .When(x => x.ReminderMinutesBefore.HasValue);
        RuleFor(x => x.EndsAtUtc)
            .GreaterThan(x => x.StartsAtUtc)
            .When(x => !x.IsAllDay)
            .WithMessage("End must be after the start.");
    }
}
