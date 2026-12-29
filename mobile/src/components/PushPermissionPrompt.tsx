import React, { useEffect, useRef, useState } from 'react';

import ModalFormCard, { ModalFormActions, ModalFormHint, ModalFormTitle } from './ModalFormCard';
import { trackUse } from '../lib/analytics';
import { useAutoPopup } from './AutoPopupSheet';
import { getPushPermissionState, syncPushToken } from '../lib/pushNotifications';
import { shouldShowPushPrePrompt } from '../lib/pushPermissionPrompt';
import { getPushPromptDismissedAt, setPushPromptDismissedAt } from '../lib/pushPermissionPromptStorage';

/**
 * In-app pre-prompt for notifications, after a league's Dashboard has loaded (coridian_, 2026-10-24). It opens by itself,
 * so it follows the one rule for every such pop-up (lib/autoPopup.ts, hook useAutoPopup): never for a brand-new account in
 * its first session (the first Today a new person sees is never covered), at most one auto pop-up per app open, and a close
 * is remembered for the day. The OS permission dialog only appears after "Turn on". "Not now" also suppresses this for 14
 * days; granted/denied never show it (denied users use the Settings toggle). Renders nothing otherwise.
 */
export default function PushPermissionPrompt({ leagueLoaded }: { leagueLoaded: boolean }) {
  const [eligible, setEligible] = useState(false);
  const [busy, setBusy] = useState(false);
  const checking = useRef(false);
  const shownTracked = useRef(false);
  const popup = useAutoPopup('push_permission', eligible);
  const visible = popup.open;

  useEffect(() => {
    if (!leagueLoaded || eligible || checking.current) return;
    checking.current = true;
    void (async () => {
      try {
        const [permission, dismissedAt] = await Promise.all([getPushPermissionState(), getPushPromptDismissedAt()]);
        if (shouldShowPushPrePrompt({ permission, leagueLoaded, dismissedAt, now: Date.now() })) setEligible(true);
      } catch {
        // Unreadable permission state: stay quiet.
      } finally {
        checking.current = false;
      }
    })();
  }, [leagueLoaded, eligible]);

  useEffect(() => {
    if (visible && !shownTracked.current) {
      shownTracked.current = true;
      trackUse('push_permission', 'prompt_shown');
    }
  }, [visible]);

  const dismiss = () => {
    popup.close();
    setEligible(false);
    trackUse('push_permission', 'prompt_dismissed');
    void setPushPromptDismissedAt(Date.now());
  };

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await syncPushToken();
      const result = await getPushPermissionState();
      trackUse('push_permission', 'prompt_accepted', { props: { os_result: result } });
    } catch {
      // The OS dialog or the token sync failed: close anyway, the Settings toggle is still there.
    } finally {
      setBusy(false);
      popup.close();
      setEligible(false);
    }
  };

  return (
    <ModalFormCard visible={visible} onClose={dismiss}>
      <ModalFormTitle>Turn on notifications?</ModalFormTitle>
      <ModalFormHint>Get alerts for injuries, lineup locks and trade offers.</ModalFormHint>
      <ModalFormActions
        cancelLabel="Not now"
        onCancel={dismiss}
        cancelDisabled={busy}
        confirmLabel="Turn on"
        onConfirm={accept}
        confirmLoading={busy}
      />
    </ModalFormCard>
  );
}
