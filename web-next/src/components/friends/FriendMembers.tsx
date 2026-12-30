"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Chip } from "@/components/ui/Chip";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { ListRow, Surface } from "@/components/ui/kit";
import { Icon } from "@/components/ui/Icon";
import { api } from "@/lib/api";
import {
  BLOCK_COPY,
  REMOVE_COPY,
  REPORT_COPY,
  UNBLOCK_COPY,
  REPORT_REASONS,
  computerTeamsLine,
  friendReasonMessage,
  memberSubtitle,
  openSpotsLine,
  type FriendEnvelope,
  type FriendLeague,
  type FriendMember,
  type FriendReportBody,
} from "@/lib/friendLeagues";
import { MemberAvatar, failureText, muted } from "./FriendParts";

export type ReportTarget = { kind: FriendReportBody["target_kind"]; seat?: number; label: string };

function Dots() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
      <circle cx="4" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="16" cy="10" r="1.6" />
    </svg>
  );
}

/** The member list: report, block and (commissioner) remove sit behind one small menu per person. Block and remove confirm in place. */
export function MemberRows({ league, onLeague, onReport, onError }: { league: FriendLeague; onLeague: (league: FriendLeague) => void; onReport: (target: ReportTarget) => void; onError: (message: string) => void }) {
  const run = async (call: () => Promise<FriendEnvelope>, fallback: string) => {
    try {
      const res = await call();
      if (res.ok && res.league) onLeague(res.league);
      else onError(res.ok ? fallback : friendReasonMessage(res.reason, res.field));
    } catch (e) {
      onError(failureText(e));
    }
  };

  const itemsFor = (m: FriendMember): MenuItem[] => {
    const items: MenuItem[] = [{ key: "report", label: REPORT_COPY.label, onSelect: () => onReport({ kind: "member", seat: m.seat, label: m.team_name }) }];
    if (m.blocked) items.push({ key: "unblock", label: UNBLOCK_COPY.label, onSelect: () => void run(() => api.unblockFriendMember(league.code, m.seat), UNBLOCK_COPY.error) });
    else items.push({ key: "block", label: BLOCK_COPY.label, confirm: true, onSelect: () => void run(() => api.blockFriendMember(league.code, m.seat), BLOCK_COPY.error) });
    if (league.is_commissioner) items.push({ key: "remove", label: REMOVE_COPY.label, destructive: true, confirm: true, onSelect: () => void run(() => api.removeFriendMember(league.code, m.seat), REMOVE_COPY.error) });
    return items;
  };

  return (
    <Surface padding="none">
      {league.members.map((m) => (
        <ListRow
          key={m.seat}
          avatar={<MemberAvatar member={m} />}
          title={m.is_you ? `${m.team_name} (you)` : m.team_name}
          subtitle={memberSubtitle(m)}
          trailing={
            m.is_you ? undefined : (
              <Menu label={`Options for ${m.team_name}`} trigger={<Dots />} items={itemsFor(m)} testId={`member-menu-${m.seat}`} />
            )
          }
        />
      ))}
      {league.seats_open > 0 ? <ListRow avatar={<span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-full" style={{ border: "1px solid var(--color-border-strong)", ...muted }}><Icon name="plus" size="sm" /></span>} title={openSpotsLine(league.seats_open)} subtitle={computerTeamsLine()} /> : null}
    </Surface>
  );
}

/**
 * Pick why, then it is sent. Not destructive, so no confirmation, just a plain thank you. The panel's state (picking, sending,
 * sent) belongs to the member it was opened for: another member gets a fresh panel, so "sent" never carries over to someone nothing
 * was sent about. It opens in view and takes focus, so choosing Report from a row menu visibly does something.
 */
export function ReportPanel(props: { code: string; target: ReportTarget; onClose: () => void }) {
  return <ReportPanelBody key={`${props.target.kind}-${props.target.seat ?? "league"}`} {...props} />;
}

function ReportPanelBody({ code, target, onClose }: { code: string; target: ReportTarget; onClose: () => void }) {
  const [state, setState] = useState<"pick" | "sending" | "sent" | "error">("pick");
  const [message, setMessage] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const heading = headingRef.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, []);

  const send = async (reason: FriendReportBody["reason"]) => {
    setState("sending");
    try {
      const res = await api.reportFriendLeague(code, { target_kind: target.kind, reason, ...(target.seat !== undefined ? { seat: target.seat } : {}) });
      if (res.ok) setState("sent");
      else {
        setMessage(friendReasonMessage(res.reason));
        setState("error");
      }
    } catch (e) {
      setMessage(failureText(e));
      setState("error");
    }
  };

  return (
    <Surface testId="report-panel">
      <div className="flex flex-col gap-3" role="group" aria-label={`Report ${target.label}`}>
        <h2 ref={headingRef} tabIndex={-1} className="text-base font-bold outline-none">{REPORT_COPY.label}: {target.label}</h2>
        {state === "sent" ? (
          <p className="text-sm" role="status" style={{ color: "var(--color-success)" }}>{REPORT_COPY.sent}</p>
        ) : (
          <>
            <p className="text-sm" style={muted}>{REPORT_COPY.prompt}</p>
            <div className="flex flex-wrap gap-2">
              {REPORT_REASONS.map((r) => (
                <Chip key={r.key} disabled={state === "sending"} onPress={() => void send(r.key)}>{r.label}</Chip>
              ))}
            </div>
            {state === "error" ? <p role="alert" className="text-sm" style={muted}>{message || REPORT_COPY.error}</p> : null}
          </>
        )}
        <Button variant="ghost" onClick={onClose}>{state === "sent" ? "Done" : "Cancel"}</Button>
      </div>
    </Surface>
  );
}
