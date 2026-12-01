namespace HUB.DashboardGateway.Dashboard;

/// <summary>
/// Minimal user profile returned by DASHBOARD /internal/v1/users/{id}.
/// <paramref name="AvatarUrl"/> is null unless the user uploaded a picture; the colour class is
/// always present and is what the UI falls back to.
/// </summary>
public sealed record UserProfile(
    Guid Id,
    string Name,
    string Email,
    string AvatarClass,
    bool IsGlobalAdmin,
    bool IsDeleted,
    string? AvatarUrl = null);
