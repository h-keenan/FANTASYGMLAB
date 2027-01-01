import assert from "node:assert/strict";
import { test } from "node:test";

import { checkSource, checkTree } from "./check_app_a11y_labels.mjs";

const found = (src) => checkSource(src, "x.tsx");

test("the real app tree passes", () => {
  assert.deepEqual(checkTree(), []);
});

test("an icon-only pressable without a label is still caught", () => {
  assert.equal(found(`<Pressable onPress={go} accessibilityRole="button"><Ionicons name="close" /></Pressable>`).length, 1);
  assert.equal(found(`<Pressable onPress={go} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" /></Pressable>`).length, 0);
});

test("an accessible backdrop that wraps controls is caught", () => {
  const bad = `<Pressable style={s.backdrop} onPress={close}><View><Button label="Done" onPress={close} /></View></Pressable>`;
  assert.match(found(bad)[0], /holds other controls/);
});

test("a row button that wraps a second button is caught", () => {
  const bad = `<PressableScale onPress={open}><AppText>Row</AppText><PressableScale onPress={rename}><AppText>Rename</AppText></PressableScale></PressableScale>`;
  assert.match(found(bad)[0], /holds other controls/);
});

test("TapOutside, accessible={false} and a read-only wrapper are fine", () => {
  assert.deepEqual(found(`<TapOutside onPress={close}><Button label="Done" onPress={close} /></TapOutside>`), []);
  assert.deepEqual(found(`<Pressable accessible={false} onPress={close}><Button label="Done" onPress={close} /></Pressable>`), []);
  assert.deepEqual(found(`<Pressable accessibilityRole="button" onPress={close}><AppText>Only text</AppText></Pressable>`), []);
});

test("the wrapper check finds the matching close tag when the same tag is nested", () => {
  const src = `<Pressable accessibilityRole="button" onPress={a}><Pressable accessibilityRole="button" onPress={b}><AppText>x</AppText></Pressable></Pressable>`;
  assert.equal(found(src).filter((m) => /holds other controls/.test(m)).length, 1);
});

test("a text field with no accessibilityLabel is caught", () => {
  assert.match(found(`<TextInput value={v} onChangeText={set} placeholder="Search" />`)[0], /no accessibilityLabel/);
  assert.match(found(`<Input value={v} onChangeText={set} />`)[0], /no accessibilityLabel/);
});

test("a named field, and a shared Input with a placeholder, are fine", () => {
  assert.deepEqual(found(`<TextInput value={v} accessibilityLabel="Search" />`), []);
  assert.deepEqual(found(`<Input value={v} placeholder="Sleeper username" />`), []);
  assert.deepEqual(found(`<PasswordInput value={v} placeholder="Password" />`), []);
  assert.deepEqual(found(`const ref = useRef<TextInput>(null);`), []);
});

test("a Pressable with an onPress and no role is caught; PressableScale, roles and hidden backdrops are fine", () => {
  assert.match(found(`<Pressable onPress={go}><AppText>Open</AppText></Pressable>`)[0], /no accessibilityRole/);
  assert.match(found(`<TouchableOpacity onPress={go}><AppText>Open</AppText></TouchableOpacity>`)[0], /no accessibilityRole/);
  assert.deepEqual(found(`<Pressable onPress={go} accessibilityRole="link"><AppText>Open</AppText></Pressable>`), []);
  assert.deepEqual(found(`<Pressable onPress={go} role="button"><AppText>Open</AppText></Pressable>`), []);
  assert.deepEqual(found(`<Pressable onPress={go} accessible={false} />`), []);
  assert.deepEqual(found(`<PressableScale onPress={go}><AppText>Open</AppText></PressableScale>`), []);
  assert.deepEqual(found(`<Pressable style={s.layer} />`), []);
});

test("a11y-ok with a reason silences one tag, and JSX inside a comment is ignored", () => {
  assert.deepEqual(found(`{/* a11y-ok: decorative */}\n<Pressable onPress={go}><AppText>x</AppText></Pressable>`), []);
  assert.deepEqual(found(` * <Pressable onPress={close}>\n * </Pressable>`), []);
});
