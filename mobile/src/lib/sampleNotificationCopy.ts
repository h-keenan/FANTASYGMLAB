/**
 * The words of the "sample notification" row in More > Notifications. One home, so the row and its answers always use the same name.
 * It is called a sample, not a test: it sends the person one real example of what a FantasyDesk notification looks like.
 */
export const SAMPLE_NOTIFICATION_LABEL = 'Send a sample notification';
export const SAMPLE_NOTIFICATION_SENT = { title: 'Sample notification sent', body: 'It should arrive shortly.' } as const;
export const SAMPLE_NOTIFICATION_FAILED = { title: 'Could not send a sample notification', body: 'Please try again in a moment.' } as const;
