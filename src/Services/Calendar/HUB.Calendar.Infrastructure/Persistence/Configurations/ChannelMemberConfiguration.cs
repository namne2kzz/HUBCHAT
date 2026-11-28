using HUB.Calendar.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace HUB.Calendar.Infrastructure.Persistence.Configurations;

/// <summary>EF mapping for <see cref="ChannelMember"/>.</summary>
public sealed class ChannelMemberConfiguration : IEntityTypeConfiguration<ChannelMember>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<ChannelMember> builder)
    {
        builder.ToTable("channel_members");

        // Composite key: the pair *is* the identity, and it makes a replayed "member added" a no-op
        // insert conflict rather than a duplicate row.
        builder.HasKey(m => new { m.ChannelId, m.UserId });

        // "Which channels is this user in?" — the list query's first step.
        builder.HasIndex(m => m.UserId);
    }
}
