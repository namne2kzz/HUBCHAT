using FluentValidation;
using HUB.Calendar.Domain.Entities;

namespace HUB.Calendar.Application.Events.Commands.UpdateEvent;

/// <summary>Validates <see cref="UpdateEventCommand"/>.</summary>
public sealed class UpdateEventValidator : AbstractValidator<UpdateEventCommand>
{
    /// <summary>Sets up the rules.</summary>
    public UpdateEventValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
        RuleFor(x => x.UserId).NotEmpty();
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
