import React, { useEffect, useState } from 'react';
import { InteractionManager, View } from 'react-native';

import { progressiveNext, progressiveShown } from '../lib/progressiveRows';

/**
 * A long run of rows inside a card that is part of a scrolling page, mounted in small steps instead of all at once.
 *
 * It draws its first `initial` rows with the page, then `step` more per idle turn until every row is there, so a 30-row roster does not
 * create all its rows in the one turn that opens the page. The rows still land in the same card (it renders a plain fragment, no wrapper
 * view), and a spacer of `rowHeight` for each row not yet drawn holds the card's final height, so the content below does not jump as rows
 * arrive. Not a virtualised list: every row is mounted eventually. A page whose WHOLE body is the list should be a FlatList instead.
 */
export default function ProgressiveRows<T>({
  items,
  renderItem,
  initial = 8,
  step = 8,
  rowHeight = 64,
}: {
  items: readonly T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  initial?: number;
  step?: number;
  rowHeight?: number;
}) {
  const total = items.length;
  const [count, setCount] = useState(Math.min(initial, total));
  useEffect(() => {
    if (Math.max(count, initial) >= total) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => setCount((c) => progressiveNext(c, initial, step, total)), 30);
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [count, total, step, initial]);
  // `count` was set when the list was still empty (rows arrive after a load): the first `initial` rows still show at once, never a bare spacer.
  const shown = progressiveShown(count, initial, total);
  return (
    <>
      {items.slice(0, shown).map(renderItem)}
      {shown < total ? <View style={{ height: (total - shown) * rowHeight }} pointerEvents="none" /> : null}
    </>
  );
}
