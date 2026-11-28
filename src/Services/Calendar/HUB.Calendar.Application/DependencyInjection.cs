using System.Reflection;
using FluentValidation;
using HUB.Calendar.Application.Common.Behaviors;
using Microsoft.Extensions.DependencyInjection;

namespace HUB.Calendar.Application;

/// <summary>Registers the calendar application layer (MediatR + validators + validation pipeline).</summary>
public static class DependencyInjection
{
    /// <summary>Adds MediatR + FluentValidation for this assembly.</summary>
    /// <param name="services">The service collection.</param>
    /// <returns>The same collection for chaining.</returns>
    public static IServiceCollection AddCalendarApplication(this IServiceCollection services)
    {
        var assembly = Assembly.GetExecutingAssembly();
        services.AddMediatR(cfg =>
        {
            cfg.RegisterServicesFromAssembly(assembly);
            cfg.AddOpenBehavior(typeof(ValidationBehavior<,>));
        });
        services.AddValidatorsFromAssembly(assembly);
        return services;
    }
}
