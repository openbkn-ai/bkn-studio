/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, type UIEvent } from "react";

const MARGIN = 12;

/**
 * Follows an answer as it grows, but never so far that the question, or the card to decide, goes
 * out of sight: both are marked `data-pin`. Once the user scrolls up it leaves them where they are.
 */
export function useFollow(threadId: string | undefined, running: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(false);
  const seen = useRef(0);
  const answering = useRef(running);

  const follow = useCallback(() => {
    const box = scroller.current;
    if (!box || !following.current) return;
    const pin = [...box.querySelectorAll("[data-pin]")].at(-1);
    const top = pin
      ? pin.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - MARGIN
      : Infinity;
    const target = Math.min(top, box.scrollHeight - box.clientHeight);
    if (target > box.scrollTop) box.scrollTop = target;
  }, []);

  useLayoutEffect(() => {
    answering.current = running;
    if (!running) return;
    following.current = true;
    follow();
  }, [follow, running]);

  // A conversation opened from the list starts at its end; one that just got its id stays.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && !answering.current) box.scrollTop = box.scrollHeight;
  }, [threadId]);

  useEffect(() => {
    if (!content.current) return undefined;
    const observer = new ResizeObserver(follow);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [follow]);

  const onScroll = ({ currentTarget: box }: UIEvent<HTMLElement>) => {
    if (box.scrollHeight - box.clientHeight - box.scrollTop < 4) {
      following.current ||= answering.current;
    } else if (box.scrollTop < seen.current) {
      following.current = false;
    }
    seen.current = box.scrollTop;
  };
  // What the user opens or closes in an old answer moves nothing.
  const onPointerDown = () => {
    following.current &&= answering.current;
  };

  return { scroller, content, onScroll, onPointerDown };
}
