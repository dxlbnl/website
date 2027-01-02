/** How long a share link stays valid. The server and the page both use this. */
export const SHARE_SESSION_TTL_MS = 10 * 60 * 1000;

/** Header with the key that shows which side of a session is asking. */
export const SHARE_KEY_HEADER = 'x-share-key';
