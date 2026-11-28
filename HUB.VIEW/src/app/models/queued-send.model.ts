import { PostMessageRequest } from './message.model';

/**
 * A message typed but not yet accepted by the server, held across reloads.
 *
 * The user was told "will send when online", so this has to outlive the tab: before it was kept
 * in a plain `Map` and a reload threw it away while the UI still promised delivery.
 */
export interface QueuedSend {
  /**
   * The send's idempotency key, and the primary key of the store. Reusing it on a retry means a
   * message the server already committed (but whose response was lost) comes back as the original
   * rather than a duplicate.
   */
  clientMessageId: string;
  /** Channel the message belongs to; the queue spans every channel, not just the open one. */
  channelId: string;
  /** Author, so a queue left by a previous user is not replayed into someone else's session. */
  authorId: string;
  /** The request exactly as it will be posted. */
  request: PostMessageRequest;
  /** When it was first queued (epoch ms), for ordering and for expiry. */
  queuedAt: number;
}
