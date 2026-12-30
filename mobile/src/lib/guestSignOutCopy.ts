/**
 * What a guest is told before signing out. A guest session has no email or password, so once it ends nothing can bring it
 * back: its leagues and settings are gone. Plain words, no emoji. Used by Home's sign-out and the Account page.
 */
export const GUEST_SIGN_OUT = {
  title: 'Sign out of guest mode?',
  message:
    'You are using a guest account. If you sign out, this guest account and the leagues you added to it cannot be recovered. To keep them, create an account first.',
  confirm: 'Sign out and lose guest data',
  cancel: 'Cancel',
} as const;

export const GUEST_SIGN_IN_EXISTING = {
  row: 'Sign in to an existing account',
  rowDescription: 'This leaves guest mode',
  title: 'Sign in to an existing account?',
  message:
    'This takes you to the sign in screen. Your current guest account and its leagues cannot be recovered afterward. To keep them, create an account instead.',
  confirm: 'Continue to sign in',
  cancel: 'Cancel',
} as const;
