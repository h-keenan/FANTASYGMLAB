# Yahoo credential keys and OAuth state key

Yahoo refresh and access tokens are Fernet-encrypted before they reach Supabase
(`modules/yahoo_credentials.py`).

## Keys

| Variable | Purpose |
| --- | --- |
| `YAHOO_CREDENTIAL_KEY` | Primary key. All new writes use it. Falls back to `ESPN_CREDENTIAL_KEY` while unset. |
| `YAHOO_CREDENTIAL_KEY_PREVIOUS` | Optional, comma separated. Older keys that may still decrypt existing rows. Never used to encrypt. |
| `ESPN_CREDENTIAL_KEY` | Always tried last for decryption, so rows written before a dedicated Yahoo key existed keep working. |
| `YAHOO_STATE_KEY` | Optional dedicated secret for the signed OAuth `state`. Without it the state key is derived (domain-separated) from the credential key, and only if no credential key exists from `YAHOO_CLIENT_SECRET`. |

Decryption uses a `MultiFernet` over those keys, so no user has to reconnect.

## Move Yahoo off the shared ESPN key (no re-auth)

1. Generate a key: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
2. Set it as `YAHOO_CREDENTIAL_KEY` and redeploy. Leave `ESPN_CREDENTIAL_KEY` as is. Old rows still decrypt through the fallback; rows are rewritten under the new key the next time a token is saved or refreshed.

## Rotate the Yahoo key

1. Generate a new key.
2. Put the current `YAHOO_CREDENTIAL_KEY` value into `YAHOO_CREDENTIAL_KEY_PREVIOUS` (append if there is already one), then set `YAHOO_CREDENTIAL_KEY` to the new key. Redeploy.
3. After every active user's tokens have refreshed (a few weeks is plenty, access tokens refresh hourly while in use), drop the old key from `YAHOO_CREDENTIAL_KEY_PREVIOUS`. Rows that were never rewritten become unreadable and those users reconnect.

An unusable (malformed) primary key turns Yahoo off rather than silently using an older key.

## OAuth state

The state is an HMAC-signed, 10 minute token. Changing which key signs it (setting `YAHOO_STATE_KEY`, or the first deploy of this change) invalidates states issued before the change: a user mid-connect sees the normal "try again" path. A state can be replayed inside its 10 minute window by the same signed-in user only; it carries the user id and is checked against the caller.
