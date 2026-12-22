import { CSP_REPORT_MAX_BYTES, CSP_REPORT_SAMPLE_RATE, summarizeCspReport } from "@/lib/cspReport";

/** The body as text, or null once it exceeds `maxBytes`. Checks Content-Length first, then caps the stream, so an oversized or
 * lying body is never buffered whole. */
async function readBounded(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * POST /api/csp-report: receives Content-Security-Policy-Report-Only violation reports (see lib/csp.ts). A sample is logged
 * as one sanitized line (directive, blocked origin, page path; no PII, see lib/cspReport.ts). Always answers 204 so a bad or
 * oversized report can never surface anywhere. Not a secret-bearing endpoint: it only logs.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    if (Math.random() >= CSP_REPORT_SAMPLE_RATE) return new Response(null, { status: 204 });
    const raw = await readBounded(request, CSP_REPORT_MAX_BYTES);
    if (raw === null) return new Response(null, { status: 204 });
    const summary = summarizeCspReport(JSON.parse(raw));
    if (summary) {
      console.warn(`csp_violation directive=${summary.directive} blocked=${summary.blocked} page=${summary.page} disposition=${summary.disposition}`);
    }
  } catch {
    // Malformed report: nothing to learn, nothing to surface.
  }
  return new Response(null, { status: 204 });
}
