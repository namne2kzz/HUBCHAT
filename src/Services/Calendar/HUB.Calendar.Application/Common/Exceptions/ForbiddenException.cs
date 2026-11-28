namespace HUB.Calendar.Application.Common.Exceptions;

/// <summary>Caller is authenticated but not allowed to touch this event. Mapped to HTTP 403.</summary>
/// <param name="message">Reason.</param>
public sealed class ForbiddenException(string message = "You cannot modify this event.") : Exception(message);
