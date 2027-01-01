"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";

import { Toast, ToastSlot } from "@/components/ui/Toast";
import { OFFLINE_ERROR_MESSAGE } from "@/lib/badDayCopy";
import { openChunk } from "@/lib/lazyChunk";

const NOTICE_MS = 4000;

/**
 * A menu, sheet or pop-up whose code downloads the first time it opens, then stays mounted (so it closes with its own motion).
 *
 * It lives in the page shell, where a thrown download error would replace the whole site, and `next/dynamic` remembers a failed download for
 * good. So this loads the component itself: when the code cannot be had it closes the overlay (`onFail`), says why, and the next tap asks again.
 */
export function lazyOverlay<P extends { open: boolean }>(load: () => Promise<ComponentType<P>>, onFail: (props: P) => void) {
  return function LazyOverlay(props: P): ReactNode {
    const [Loaded, setLoaded] = useState<ComponentType<P> | null>(null);
    const [failed, setFailed] = useState(false);
    const latest = useRef(props);
    useEffect(() => {
      latest.current = props;
    });
    const wanted = props.open && !Loaded;
    useEffect(() => {
      if (!wanted) return;
      let live = true;
      openChunk(load).then(
        (component) => {
          if (live) setLoaded(() => component);
        },
        () => {
          if (!live) return;
          setFailed(true);
          onFail(latest.current);
        },
      );
      return () => {
        live = false;
      };
    }, [wanted]);
    useEffect(() => {
      if (!failed) return;
      const timer = window.setTimeout(() => setFailed(false), NOTICE_MS);
      return () => window.clearTimeout(timer);
    }, [failed]);
    return (
      <>
        {Loaded ? <Loaded {...props} /> : null}
        <ToastSlot show={failed}>
          <Toast message={OFFLINE_ERROR_MESSAGE} tone="error" />
        </ToastSlot>
      </>
    );
  };
}
