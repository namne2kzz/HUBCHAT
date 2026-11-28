namespace HUB.Calendar.Application.Common.Exceptions;

/// <summary>Referenced calendar event does not exist. Mapped to HTTP 404.</summary>
/// <param name="message">Reason.</param>
public sealed class NotFoundException(string message = "Event not found.") : Exception(message);
