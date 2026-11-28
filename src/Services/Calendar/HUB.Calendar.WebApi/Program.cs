using HUB.Calendar.Application;
using HUB.Calendar.Infrastructure;
using HUB.Calendar.Infrastructure.Persistence;
using HUB.Calendar.WebApi.Common;
using HUB.Shared.Auth;
using HUB.Shared.Observability;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHubObservability("hub-calendar");
builder.Services.AddHubJwtAuth(builder.Configuration);
builder.Services.AddCalendarApplication();
builder.Services.AddCalendarInfrastructure(builder.Configuration);
builder.Services.AddControllers();
builder.Services.AddHealthChecks();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
    await scope.ServiceProvider.GetRequiredService<CalendarDbContext>().Database.MigrateAsync();

app.UseMiddleware<ExceptionHandlingMiddleware>();
app.MapHubHealthChecks();
app.UseHubAuth();
app.MapControllers();
app.Run();
