namespace HUB.Calendar.Domain.Common;

/// <summary>Base entity: identity + audit timestamps.</summary>
public abstract class Entity
{
    /// <summary>Unique identifier.</summary>
    public Guid Id { get; protected set; } = Guid.NewGuid();

    /// <summary>UTC creation time.</summary>
    public DateTime CreatedAt { get; protected set; } = DateTime.UtcNow;

    /// <summary>UTC time of the last change; null until first updated.</summary>
    public DateTime? UpdatedAt { get; protected set; }

    /// <summary>Stamps <see cref="UpdatedAt"/> with the current UTC time.</summary>
    protected void Touch() => UpdatedAt = DateTime.UtcNow;
}
