using FluentValidation;

namespace HUB.Calendar.Application.Events.Queries.ListEvents;

/// <summary>Validates <see cref="ListEventsQuery"/>.</summary>
public sealed class ListEventsValidator : AbstractValidator<ListEventsQuery>
{
    /// <summary>Longest range one request may ask for: 62 days, enough for a month view with both gutters.</summary>
    public const int MaxRangeDays = 62;

    /// <summary>Sets up the rules.</summary>
    /// <remarks>
    /// The range cap is what keeps a month view from turning into "give me every event I can see": without
    /// it a client can ask for a decade and make the service page through the whole table.
    /// </remarks>
    public ListEventsValidator()
    {
        RuleFor(x => x.WorkspaceId).NotEmpty();
        RuleFor(x => x.UserId).NotEmpty();
        RuleFor(x => x.ToUtc).GreaterThan(x => x.FromUtc).WithMessage("'to' must be after 'from'.");
        RuleFor(x => x)
            .Must(x => (x.ToUtc - x.FromUtc).TotalDays <= MaxRangeDays)
            .WithMessage($"Range must be at most {MaxRangeDays} days.");
    }
}
