"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api";
import {
  REPORT_CATEGORIES,
  REPORT_COPY,
  REPORT_MAX_LENGTH,
  attachedLine,
  canSendReport,
  reportBody,
  type ReportCategory,
} from "@/lib/reportProblem";

type Status = "idle" | "sending" | "sent" | "failed";

/**
 * "Report a problem": a short sheet with a category, a free-text note and the screen and build attached automatically.
 * Submits to POST /v1/feedback/report (stored as the user's own feedback row, nothing is emailed). Quiet by design:
 * opened from a small row in Account. Mobile twin: mobile/src/components/ReportProblemSheet.tsx; copy: lib/reportProblem.ts.
 */
export function ReportProblemSheet({ open, onClose, screen }: { open: boolean; onClose: () => void; screen: string }) {
  const [category, setCategory] = useState<ReportCategory>("wrong_data");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const ctx = { screen, platform: "web" as const, build: "web" };

  const close = () => {
    onClose();
    if (status === "sent") {
      setMessage("");
      setStatus("idle");
    }
  };

  const send = async () => {
    if (!canSendReport(message)) return;
    setStatus("sending");
    try {
      const result = await api.postProblemReport(reportBody(category, message, ctx));
      setStatus(result.ok ? "sent" : "failed");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <Sheet open={open} onClose={close} title={REPORT_COPY.title} description={REPORT_COPY.description} size="sm" testId="report-problem-sheet">
      {status === "sent" ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="m-0 text-sm" style={{ color: "var(--color-success)" }}>
            {REPORT_COPY.thanks}
          </p>
          <Button variant="secondary" size="sm" onClick={close}>
            Close
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div role="group" aria-label={REPORT_COPY.categoryLabel} className="flex flex-col gap-2">
            <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
              {REPORT_COPY.categoryLabel}
            </span>
            <div className="flex flex-wrap gap-2">
              {REPORT_CATEGORIES.map((item) => (
                <Button
                  key={item.key}
                  variant="secondary"
                  accent={category === item.key}
                  size="sm"
                  aria-pressed={category === item.key}
                  onClick={() => setCategory(item.key)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-2">
            <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
              {REPORT_COPY.messageLabel}
            </span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={REPORT_MAX_LENGTH}
              rows={4}
              placeholder={REPORT_COPY.messagePlaceholder}
              className="glass-input px-3 py-2 text-sm"
              style={{ color: "var(--color-text-primary)", resize: "vertical" }}
            />
          </label>
          <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="report-attached">
            {attachedLine(ctx)}
          </p>
          {status === "failed" ? (
            <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {REPORT_COPY.failed}
            </p>
          ) : null}
          <Button variant="primary" loading={status === "sending"} disabled={!canSendReport(message)} onClick={() => void send()}>
            {status === "sending" ? REPORT_COPY.sending : REPORT_COPY.send}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
