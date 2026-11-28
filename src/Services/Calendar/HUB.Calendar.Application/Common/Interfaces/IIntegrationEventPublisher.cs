using HUB.Shared.Contracts;

namespace HUB.Calendar.Application.Common.Interfaces;

/// <summary>Publishes integration events (via the transactional outbox).</summary>
public interface IIntegrationEventPublisher
{
    /// <summary>Publishes an integration event.</summary>
    /// <typeparam name="TEvent">Event type.</typeparam>
    /// <param name="event">The event to publish.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>A task that completes when the event is staged in the outbox.</returns>
    Task PublishAsync<TEvent>(TEvent @event, CancellationToken ct) where TEvent : IntegrationEvent;
}
