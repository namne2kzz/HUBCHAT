namespace HUB.DashboardGateway.Dashboard;

/// <summary>A user's chosen display timezone, for showing their local time in a DM header.</summary>
/// <param name="UserId">The user.</param>
/// <param name="TimeZone">IANA zone id, or null when they have not chosen one.</param>
public sealed record UserTimezone(Guid UserId, string? TimeZone);
