namespace HUB.Calendar.Domain.Common;

/// <summary>Thrown when a calendar domain invariant is violated.</summary>
/// <param name="message">Reason.</param>
public sealed class DomainException(string message) : Exception(message);
