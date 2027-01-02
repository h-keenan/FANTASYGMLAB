import type { ReactNode } from "react";

/**
 * The one layout for a page that is not there (404) and for a page that broke: a big code (404 only), a plain title, one line and
 * one or two buttons, left aligned over the animated stadium background the landing uses. app/not-found.tsx and app/error.tsx both
 * render this, so the two read alike. The title is the page's one h1.
 */
export function StatusPage({
  code,
  title,
  body,
  testId,
  children,
}: {
  /** "404", for a missing page only. Decorative: the title says it in words. */
  code?: string;
  title: string;
  body: string;
  testId?: string;
  /** The buttons, and anything that belongs under them. */
  children?: ReactNode;
}) {
  return (
    <main className="status-page fd-landing-dark flex flex-1 flex-col" data-testid={testId}>
      <div className="onboarding-field" aria-hidden="true" />
      <div className="onboarding-sweep" aria-hidden="true" />
      <div className="status-page-body">
        {code ? (
          <p className="status-page-code" aria-hidden="true">
            {code}
          </p>
        ) : null}
        <h1 className="status-page-title">{title}</h1>
        <p className="status-page-line">{body}</p>
        <div className="status-page-actions">{children}</div>
      </div>
    </main>
  );
}
