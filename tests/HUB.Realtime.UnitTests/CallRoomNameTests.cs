using HUB.Realtime.WebApi.Calls;
using Shouldly;
using Xunit;

namespace HUB.Realtime.UnitTests;

/// <summary>
/// Both sides of a call derive the room name independently. If they ever disagreed, two people
/// ringing each other would sit in separate rooms hearing silence — a failure that looks like a
/// network fault and is not one.
/// </summary>
public sealed class CallRoomNameTests
{
    private static readonly Guid Channel = Guid.Parse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");

    [Fact]
    public void TheSameChannelAlwaysGivesTheSameRoom()
    {
        CallRoomName.ForChannel(Channel).ShouldBe(CallRoomName.ForChannel(Channel));
    }

    [Fact]
    public void DifferentChannelsGiveDifferentRooms()
    {
        CallRoomName.ForChannel(Channel).ShouldNotBe(CallRoomName.ForChannel(Guid.NewGuid()));
    }

    [Fact]
    public void AChannelRoomCannotCollideWithAMeetingRoom()
    {
        // Same guid, different kind of call: a shared name would merge two unrelated calls.
        CallRoomName.ForChannel(Channel).ShouldNotBe(CallRoomName.ForMeeting(Channel));
    }

    [Fact]
    public void TheNameCarriesNoSeparatorsThatWouldNeedEscaping()
    {
        // LiveKit room names travel in URLs and logs; hyphenless guid form keeps them opaque.
        CallRoomName.ForChannel(Channel).ShouldBe("channel-aaaaaaaabbbbccccddddeeeeeeeeeeee");
    }
}
