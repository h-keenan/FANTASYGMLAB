import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { legalPagesFor, type LegalContentFile } from './legalPages.ts';

interface Page {
  title: string;
  kicker: string;
  note: string;
  sections: { title: string; paragraphs: string[]; bullets: string[] }[];
}

const content = JSON.parse(readFileSync(join(import.meta.dirname, '../data/legalContent.json'), 'utf8')) as LegalContentFile<Page>;
const text = (pages: Record<string, Page>) =>
  Object.values(pages)
    .flatMap((p) => [p.kicker, p.note, ...p.sections.flatMap((s) => [s.title, ...s.paragraphs, ...s.bullets])])
    .join('\n');

test('the iPhone app reads Apple wording only: no Stripe, Google Play, Android or web checkout', () => {
  const ios = text(legalPagesFor(content, 'ios'));
  for (const word of ['Stripe', 'Google Play', 'Android', 'web app', 'Premium']) assert.ok(!ios.includes(word), word);
  assert.ok(ios.includes('Apple ID'));
});

test('Android reads Google wording only', () => {
  const android = text(legalPagesFor(content, 'android'));
  for (const word of ['Stripe', 'Settings > [your name]', 'Apple ID', 'web app', 'Premium']) assert.ok(!android.includes(word), word);
  assert.ok(android.includes('Google Play'));
});

test('the web (and any other surface) reads the website wording, with no store steps', () => {
  const web = text(legalPagesFor(content, 'web'));
  assert.ok(web.includes('Stripe'));
  for (const word of ['Apple ID', 'Google Play Store', 'Android', 'Premium']) assert.ok(!web.includes(word), word);
});

test('every surface calls the product Pro and lists the same benefits', () => {
  const benefits = (os: string) => legalPagesFor(content, os).subscription_terms.sections.find((s) => s.title === 'What Pro includes')?.bullets;
  assert.ok((benefits('web') ?? []).length >= 5);
  assert.deepEqual(benefits('ios'), benefits('web'));
  assert.deepEqual(benefits('android'), benefits('web'));
  assert.equal(legalPagesFor(content, 'ios').subscription_terms.kicker, 'Pro Subscription');
});

test('the terms promise the same on every surface: no refund of the current period, 24 hours before renewal', () => {
  for (const os of ['web', 'ios', 'android']) {
    const pages = legalPagesFor(content, os);
    assert.ok(text({ s: pages.subscription_terms }).includes('does not refund the current billing period'));
    assert.ok(text({ s: pages.refund }).includes('does not refund the current billing period'));
  }
  assert.ok(text(legalPagesFor(content, 'ios')).includes('at least 24 hours before renewal'));
});
