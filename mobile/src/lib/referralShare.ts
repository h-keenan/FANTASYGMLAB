/**
 * What the share sheet gets so the link shows ONCE: iOS prints the message AND the url, so the message carries the words and the url
 * the link; Android ignores `url`, so its message carries both. Every share of the invite link goes through this.
 */
export function referralShareContent(link: string, os: string): { message: string; url?: string } {
  return os === 'ios' ? { message: 'Join me on FantasyDesk', url: link } : { message: `Join me on FantasyDesk: ${link}` };
}

