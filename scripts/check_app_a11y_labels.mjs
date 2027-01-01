#!/usr/bin/env node
// Guard (accessibility audit 2026-11): an icon-only pressable in the app must name itself for VoiceOver / TalkBack.
// A <Pressable>, <PressableScale>, <TouchableOpacity> or <TouchableHighlight> whose children hold an icon
// (<Ionicons>, <Icon>, <MaterialIcons>, <Feather>, ...) and no text (<Text>, <AppText>, {expression text}) needs an
// accessibilityLabel (or accessibilityLabelledBy) on the opening tag. A pressable that is intentionally decorative may carry
// `a11y-ok: reason` in a comment on the line above or inside the opening tag.
//
// Three more mistakes that cannot come back (accessibility pass 2026-12):
//  1. An accessible wrapper around other controls. A Pressable (or PressableScale / Touchable*) with an onPress that holds another
//     pressable, Button or text field hides them from VoiceOver on iOS. Use <TapOutside> (components/PopupBackdrop.tsx) for a pop-up
//     backdrop, `accessible={false}`, or split the row so the main area is the button and the action sits beside it.
//  2. A text field with no name. <TextInput> needs accessibilityLabel; the shared <Input> / <PasswordInput> take their name from
//     `placeholder` (components/Input.tsx) or an explicit accessibilityLabel.
//  3. A <Pressable> / <Touchable*> with an onPress and no accessibilityRole (or role). PressableScale already defaults to "button".
// All three honor `a11y-ok: reason` on the line above or inside the opening tag, and skip a tag that spreads props ({...props}).
//
// Usage: node scripts/check_app_a11y_labels.mjs   (exit 1 on any violation)
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TREE = path.join(ROOT, "mobile/src");
const OPEN = /<(Pressable|PressableScale|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback)\b/g;
const ICON = /<(Ionicons|MaterialIcons|MaterialCommunityIcons|Feather|FontAwesome\d?|AntDesign|Entypo|Icon|AppIcon|SvgIcon)\b/;
const TEXTY = /<(Text|AppText|RNText|Animated\.Text|StatValue|ValueStat|Chip|Badge|PositionBadge|TierBadge)\b/;
// Avatars are decorative (PlayerAvatar hides itself unless given an accessibilityLabel), so an avatar is not a name: a pressable holding
// only avatars needs its own label, same as an icon-only one.
const AVATAR = /<(PlayerAvatar|Avatar|TeamAvatar|PickAvatar|ProspectAvatar|PlayerAvatarSlot)\b/;
const AVATAR_LABEL = /accessibilityLabel\s*=\s*[{"']/;
const HIDDEN = /accessibilityElementsHidden|importantForAccessibility="no/;
const LABEL = /accessibilityLabel(ledBy)?\s*=/;
const NAMED = /accessibilityLabel(ledBy)?\s*=|aria-label(ledby)?\s*=/;
const WRAPPER = /<(Pressable|PressableScale|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback)\b/g;
const CONTROL = /<(Pressable|PressableScale|TouchableOpacity|TouchableHighlight|Button|TextInput|Input|PasswordInput)\b/;
const FIELD = /<(TextInput|Input|PasswordInput)(?=[\s/])/g;
const RAW_TOUCHABLE = /<(Pressable|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback)\b/g;
const ROLE = /accessibilityRole\s*=|\brole\s*=/;
const SKIPPED = /accessible=\{false\}|accessibilityElementsHidden|importantForAccessibility="no/;

export function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.tsx$/.test(name) && !/\.test\./.test(name)) yield full;
  }
}

// End index of the JSX opening tag that starts at `start` (handles `=>` and braces inside attributes).
function openingTagEnd(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const c = src[i];
    if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0 && src[i - 1] !== "=") return i;
  }
  return -1;
}


function lineOf(src, index) {
  return src.slice(0, index).split("\n").length;
}
/** A match inside a comment (a docstring showing example JSX) is not code. */
function inComment(src, index) {
  const start = src.lastIndexOf("\n", index) + 1;
  return /^\s*(\*|\/\/|\/\*)/.test(src.slice(start, index));
}
function okAbove(src, index) {
  const line = lineOf(src, index);
  return /a11y-ok/.test(src.split("\n")[line - 2] || "");
}

/** The matching `</tag>` for the opening tag that ends at `end`, counting nested same-name tags; -1 when there is none. */
function closeOf(src, tag, end) {
  let depth = 1;
  const re = new RegExp(`<(/?)${tag}\\b`, "g");
  re.lastIndex = end + 1;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[1] === "/") {
      depth -= 1;
      if (depth === 0) return m.index;
    } else {
      const e = openingTagEnd(src, m.index);
      if (e !== -1 && !src.slice(m.index, e + 1).endsWith("/>")) depth += 1;
    }
  }
  return -1;
}

/** Every violation in one file's source: a list of "file:line: message". Pure, so the tests can feed it snippets. */
export function checkSource(src, file = "file.tsx") {
  const out = [];
  const where = (index) => `${file}:${lineOf(src, index)}`;
  for (const m of src.matchAll(OPEN)) {
    const tag = m[1];
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (opening.endsWith("/>")) continue; // self-closing: no children to be icon-only
    const closeIdx = closeOf(src, tag, end);
    if (closeIdx === -1) continue;
    const children = src.slice(end + 1, closeIdx);
    const iconOnly = ICON.test(children);
    const avatarOnly = !iconOnly && AVATAR.test(children);
    if (!iconOnly && !avatarOnly) continue;
    if (TEXTY.test(children) || />\s*[A-Za-z][^<{}]*</.test(children)) continue;
    // A label on the avatar itself (PlayerAvatar accessibilityLabel=...) names the pressable too.
    if (avatarOnly && AVATAR_LABEL.test(children)) continue;
    if (LABEL.test(opening) || HIDDEN.test(opening) || SKIPPED.test(opening) || /a11y-ok/.test(opening)) continue;
    if (okAbove(src, m.index)) continue;
    out.push(`${where(m.index)}: <${tag}> holds only an icon or avatar and has no accessibilityLabel`);
  }
  // 1. An accessible wrapper around other controls.
  for (const m of src.matchAll(WRAPPER)) {
    if (inComment(src, m.index)) continue;
    const tag = m[1];
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (opening.endsWith("/>") || !/onPress\s*=/.test(opening) || SKIPPED.test(opening) || /a11y-ok/.test(opening) || okAbove(src, m.index)) continue;
    const closeIdx = closeOf(src, tag, end);
    if (closeIdx === -1) continue;
    if (CONTROL.test(src.slice(end + 1, closeIdx))) {
      out.push(`${where(m.index)}: <${tag}> is an accessible button that holds other controls; iOS hides them. Use <TapOutside> for a backdrop, accessible={false}, or make the main area the button with the action beside it`);
    }
  }
  // 2. A text field with no name.
  for (const m of src.matchAll(FIELD)) {
    if (inComment(src, m.index)) continue;
    const tag = m[1];
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (NAMED.test(opening) || /\{\.\.\./.test(opening) || /a11y-ok/.test(opening) || okAbove(src, m.index)) continue;
    if (tag !== "TextInput" && /\bplaceholder\s*=/.test(opening)) continue; // Input / PasswordInput name themselves from the placeholder
    out.push(`${where(m.index)}: <${tag}> has no accessibilityLabel (its name must stay after typing)`);
  }
  // 3. A pressable that does something but is never announced as a button (or whatever it is).
  for (const m of src.matchAll(RAW_TOUCHABLE)) {
    if (inComment(src, m.index)) continue;
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (!/onPress\s*=/.test(opening) || ROLE.test(opening) || SKIPPED.test(opening) || /\{\.\.\./.test(opening) || /a11y-ok/.test(opening) || okAbove(src, m.index)) continue;
    out.push(`${where(m.index)}: <${m[1]}> has an onPress and no accessibilityRole`);
  }
  return out;
}

export function checkTree(tree = TREE) {
  const bad = [];
  for (const file of walk(tree)) bad.push(...checkSource(readFileSync(file, "utf8"), path.relative(ROOT, file)));
  return bad;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bad = checkTree();
  if (bad.length) {
    console.error(`App accessibility mistakes (${bad.length}):\n${bad.join("\n")}`);
    process.exit(1);
  }
  console.log("check_app_a11y_labels: ok");
}
