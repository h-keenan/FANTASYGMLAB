// Run with: node --experimental-strip-types --test src/lib/footerStep.test.ts
// The UI-thread footer rule (footerStep.ts) must decide exactly like the shared rule the web uses (bottomNav.nextFooterScroll).
import test from 'node:test';
import assert from 'node:assert/strict';

import { nextFooterScroll } from './bottomNav.ts';
import { stepFooterScroll, type FooterScrollState } from './footerStep.ts';

test('the UI-thread footer rule matches bottomNav.nextFooterScroll on random scrolls', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let run = 0; run < 50; run++) {
    let a: FooterScrollState = { hidden: false, lastY: 0, anchorY: 0, dir: 0 };
    let b = { hidden: false, lastY: 0, anchorY: 0, dir: 0 };
    let y = 0;
    for (let i = 0; i < 200; i++) {
      y = Math.max(0, y + (rnd() - 0.45) * 60);
      a = stepFooterScroll(a, y);
      b = nextFooterScroll(b, y, false);
      assert.equal(a.hidden, b.hidden, `hidden differs at run ${run} step ${i} (y=${y})`);
      assert.equal(a.anchorY, b.anchorY);
    }
  }
});
