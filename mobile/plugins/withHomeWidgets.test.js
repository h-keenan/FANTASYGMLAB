const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const xcode = require('xcode');
const { compileModsAsync } = require('@expo/config-plugins/build/plugins/mod-compiler');

const withLiveActivities = require('./withLiveActivities.js');
const withHomeWidgetsAndroid = require('./withHomeWidgetsAndroid.js');

const PBX = path.join(__dirname, '..', 'ios', 'FantasyGMLab.xcodeproj', 'project.pbxproj');
const NATIVE = path.join(__dirname, '..', 'native');

const MAIN_APPLICATION = `package com.fantasygmlab.app

import android.app.Application

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost

class MainApplication : Application(), ReactApplication {
  override val reactNativeHost: ReactNativeHost = ReactNativeHostWrapper(
      this,
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here, for example:
              // add(MyReactNativePackage())
            }
      }
  )
}
`;
const MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:name=".MainApplication" android:allowBackup="false">
    <activity android:name=".MainActivity" android:exported="true" android:launchMode="singleTask">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
    </activity>
  </application>
</manifest>
`;

function withSwitches(env, fn) {
  const keys = ['FANTASYDESK_LIVE_ACTIVITIES', 'FANTASYDESK_HOME_WIDGETS'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  const restore = () => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.finally(restore);
    restore();
    return r;
  } catch (e) {
    restore();
    throw e;
  }
}

function makeAndroidProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-android-'));
  const main = path.join(root, 'android', 'app', 'src', 'main');
  fs.mkdirSync(path.join(main, 'java', 'com', 'fantasygmlab', 'app'), { recursive: true });
  fs.writeFileSync(path.join(main, 'AndroidManifest.xml'), MANIFEST);
  fs.writeFileSync(path.join(main, 'java', 'com', 'fantasygmlab', 'app', 'MainApplication.kt'), MAIN_APPLICATION);
  return root;
}

function listFiles(dir, base = dir) {
  const out = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, listFiles(p, base));
    else out[path.relative(base, p)] = fs.readFileSync(p, 'utf8');
  }
  return out;
}

async function runAndroid(root, env) {
  return withSwitches(env, async () => {
    let config = { name: 'x', slug: 'x', android: { package: 'com.fantasygmlab.app' } };
    config = withHomeWidgetsAndroid(config);
    await compileModsAsync(config, { projectRoot: root, platforms: ['android'], assertMissingModProviders: false });
    return config;
  });
}

// ---- switch OFF: nothing changes

test('both plugins return the config object untouched when no switch is set', () => {
  withSwitches({}, () => {
    const cfg = { name: 'x', android: { package: 'com.fantasygmlab.app' } };
    assert.equal(withHomeWidgetsAndroid(cfg), cfg);
    assert.equal(withLiveActivities(cfg), cfg);
    assert.equal(cfg.mods, undefined, 'no native mods were registered');
  });
});

test('only the exact value 1 turns a switch on', () => {
  for (const v of ['0', '', 'true', 'on', 'yes']) {
    withSwitches({ FANTASYDESK_HOME_WIDGETS: v }, () => {
      assert.equal(withHomeWidgetsAndroid.isEnabled(), false, `value "${v}"`);
      assert.equal(withLiveActivities.isHomeWidgetsEnabled(), false, `value "${v}"`);
    });
  }
  withSwitches({ FANTASYDESK_HOME_WIDGETS: '1' }, () => {
    assert.equal(withHomeWidgetsAndroid.isEnabled(), true);
    assert.equal(withLiveActivities.isHomeWidgetsEnabled(), true);
  });
});

test('the widgets switch is separate from the Live Activities switch (each one alone)', () => {
  withSwitches({ FANTASYDESK_LIVE_ACTIVITIES: '1' }, () => {
    assert.equal(withHomeWidgetsAndroid.isEnabled(), false);
    assert.equal(withLiveActivities.isHomeWidgetsEnabled(), false);
    assert.equal(withLiveActivities.isEnabled(), true);
  });
  withSwitches({ FANTASYDESK_HOME_WIDGETS: '1' }, () => {
    assert.equal(withLiveActivities.isEnabled(), false);
  });
});

test('Android, switch off: the generated project is byte-identical after the plugin chain runs', async () => {
  const root = makeAndroidProject();
  const before = listFiles(root);
  const config = await runAndroid(root, {});
  assert.deepEqual(listFiles(root), before);
  assert.deepEqual(config.mods.android, {}, 'no Android mods were registered');
});

test('Android, only Live Activities on: the generated project is still byte-identical', async () => {
  const root = makeAndroidProject();
  const before = listFiles(root);
  await runAndroid(root, { FANTASYDESK_LIVE_ACTIVITIES: '1' });
  assert.deepEqual(listFiles(root), before);
});

test('iOS, switch off, Live Activities only: file lists and the project are the original ones', () => {
  assert.deepEqual(withLiveActivities.extSwift({ liveActivities: true, homeWidgets: false }), [
    'FantasyDeskActivityAttributes.swift',
    'FantasyDeskWidgetBundle.swift',
    'FantasyDeskLiveActivityWidget.swift',
    'FantasyDeskAlertsWidget.swift',
  ]);
  assert.deepEqual(withLiveActivities.bridgeFiles({ liveActivities: true, homeWidgets: false }), [
    'FantasyDeskActivityAttributes.swift',
    'FantasyDeskLiveActivityModule.swift',
    'FantasyDeskLiveActivityModule.m',
  ]);
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pbx-')), 'project.pbxproj');
  fs.copyFileSync(PBX, tmp);
  const proj = xcode.project(tmp);
  proj.parseSync();
  withLiveActivities.addTargets(proj, { projectName: 'FantasyGMLab', bundleId: 'com.fantasygmlab.app' });
  const out = proj.writeSync();
  assert.ok(!/HomeWidget|FD_HOME_WIDGETS/.test(out), 'no home widget file or flag leaks into a Live Activities only project');
  assert.match(out, /FD_LIVE_ACTIVITIES/);
});

// ---- switch ON: the right things appear

test('iOS, widgets switch on alone: widgets and their bridge, no Live Activity code', () => {
  const on = { liveActivities: false, homeWidgets: true };
  assert.deepEqual(withLiveActivities.extSwift(on), [
    'FantasyDeskWidgetBundle.swift',
    'FantasyDeskHomeWidgetShared.swift',
    'FantasyDeskHomeWidgets.swift',
  ]);
  assert.deepEqual(withLiveActivities.bridgeFiles(on), [
    'FantasyDeskHomeWidgetShared.swift',
    'FantasyDeskHomeWidgetsModule.swift',
    'FantasyDeskHomeWidgetsModule.m',
  ]);
  assert.equal(withLiveActivities.compilationConditions(on), '"$(inherited) FD_HOME_WIDGETS"');
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pbx-')), 'project.pbxproj');
  fs.copyFileSync(PBX, tmp);
  const proj = xcode.project(tmp);
  proj.parseSync();
  withLiveActivities.addTargets(proj, { projectName: 'FantasyGMLab', bundleId: 'com.fantasygmlab.app', ...on });
  const out = proj.writeSync();
  assert.match(out, /FantasyDeskHomeWidgets\.swift in Sources/);
  assert.match(out, /FantasyDeskHomeWidgetsModule\.m in Sources/);
  assert.match(out, /FD_HOME_WIDGETS/);
  assert.ok(!/LiveActivityModule|FantasyDeskLiveActivityWidget|FD_LIVE_ACTIVITIES/.test(out));
  assert.match(out, /com\.fantasygmlab\.app\.widgets/);
});

test('iOS, both switches: both sets, one extension target', () => {
  const on = { liveActivities: true, homeWidgets: true };
  assert.equal(withLiveActivities.compilationConditions(on), '"$(inherited) FD_LIVE_ACTIVITIES FD_HOME_WIDGETS"');
  const files = withLiveActivities.extSwift(on);
  assert.ok(files.includes('FantasyDeskHomeWidgets.swift') && files.includes('FantasyDeskLiveActivityWidget.swift'));
  assert.equal(new Set(files).size, files.length);
});

test('iOS: every Swift file the plugin copies exists in the repo', () => {
  const on = { liveActivities: true, homeWidgets: true };
  for (const f of [...withLiveActivities.extSwift(on), ...withLiveActivities.bridgeFiles(on), 'Info.plist', 'FantasyDeskWidgets.entitlements']) {
    assert.ok(withLiveActivities.SOURCES[f], `${f} has a source folder`);
    assert.ok(fs.existsSync(path.join(withLiveActivities.SOURCES[f], f)), `${f} exists`);
  }
});

test('Android, switch on: receivers, package registration, Kotlin and resources land in the project', async () => {
  const root = makeAndroidProject();
  const before = listFiles(root);
  await runAndroid(root, { FANTASYDESK_HOME_WIDGETS: '1' });
  const after = listFiles(root);
  const manifest = after[path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml')];
  for (const w of withHomeWidgetsAndroid.WIDGETS) {
    assert.match(manifest, new RegExp(`\\.homewidgets\\.${w.cls}`));
    assert.match(manifest, new RegExp(`@xml/${w.info}`));
  }
  assert.equal((manifest.match(/APPWIDGET_UPDATE/g) || []).length, 3);
  assert.ok(!/android\.permission/.test(manifest), 'no permission added');
  const main = after[path.join('android', 'app', 'src', 'main', 'java', 'com', 'fantasygmlab', 'app', 'MainApplication.kt')];
  assert.match(main, /import com\.fantasygmlab\.app\.homewidgets\.FantasyDeskHomeWidgetsPackage/);
  assert.match(main, /add\(FantasyDeskHomeWidgetsPackage\(\)\)/);
  const kt = after[path.join('android', 'app', 'src', 'main', 'java', 'com', 'fantasygmlab', 'app', 'homewidgets', 'HomeWidgetRenderer.kt')];
  assert.match(kt, /^package com\.fantasygmlab\.app\.homewidgets/);
  assert.match(kt, /import com\.fantasygmlab\.app\.R\n/);
  assert.ok(!/__PACKAGE__/.test(Object.values(after).join('\n')));
  const added = Object.keys(after).filter((k) => !(k in before));
  assert.ok(added.some((k) => k.endsWith('fd_widget_colors.xml') && k.includes('values-night')));
  assert.ok(added.every((k) => k.startsWith(path.join('android', 'app', 'src', 'main'))), 'nothing outside android/app/src/main');
});

test('Android plugin steps are idempotent (a second prebuild changes nothing more)', () => {
  const once = withHomeWidgetsAndroid.addPackageToMainApplication(MAIN_APPLICATION, 'com.fantasygmlab.app');
  assert.equal(withHomeWidgetsAndroid.addPackageToMainApplication(once, 'com.fantasygmlab.app'), once);
  assert.throws(() => withHomeWidgetsAndroid.addPackageToMainApplication('class Foo', 'x.y'), /package list/);
});

// ---- the uncompiled native code at least agrees with itself

test('Android: every R.layout / R.id / R.color / R.drawable the Kotlin uses is defined, and every layout id is real', () => {
  const root = path.join(NATIVE, 'home-widgets', 'android');
  const kotlin = fs
    .readdirSync(path.join(root, 'kotlin'))
    .map((f) => fs.readFileSync(path.join(root, 'kotlin', f), 'utf8'))
    .join('\n');
  const res = withHomeWidgetsAndroid.resourceFiles().map((r) => [r, fs.readFileSync(path.join(root, 'res', r), 'utf8')]);
  const all = res.map(([, t]) => t).join('\n');
  const layouts = new Set(res.filter(([r]) => r.startsWith('layout')).map(([r]) => path.basename(r, '.xml')));
  const ids = new Set([...all.matchAll(/@\+id\/(\w+)/g)].map((m) => m[1]));
  const colors = new Set([...all.matchAll(/<color name="(\w+)"/g)].map((m) => m[1]));
  for (const m of kotlin.matchAll(/R\.layout\.(\w+)/g)) assert.ok(layouts.has(m[1]), `layout ${m[1]}`);
  for (const m of kotlin.matchAll(/R\.color\.(\w+)/g)) assert.ok(colors.has(m[1]), `color ${m[1]}`);
  for (const m of kotlin.matchAll(/R\.id\.(\w+)/g)) assert.ok(ids.has(m[1]), `id ${m[1]}`);
  for (const m of all.matchAll(/@color\/(\w+)/g)) assert.ok(colors.has(m[1]), `color ref ${m[1]}`);
  for (const m of all.matchAll(/@drawable\/(\w+)/g)) assert.ok(res.some(([r]) => r === path.join('drawable', `${m[1]}.xml`)), `drawable ${m[1]}`);
  for (const m of all.matchAll(/@layout\/(\w+)/g)) assert.ok(layouts.has(m[1]), `layout ref ${m[1]}`);
  // Every widget has a small and a medium layout, and day and night colors define the same names.
  for (const k of ['matchup', 'move', 'alerts']) for (const s of ['small', 'medium']) assert.ok(layouts.has(`fd_widget_${k}_${s}`));
  const names = (file) => new Set([...fs.readFileSync(path.join(root, 'res', file), 'utf8').matchAll(/<color name="(\w+)"/g)].map((m) => m[1]));
  assert.deepEqual([...names('values/fd_widget_colors.xml')].sort(), [...names('values-night/fd_widget_colors.xml')].sort());
});

test('no user-facing widget text says "live" and none uses an em dash', () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(path.join(NATIVE, 'home-widgets'));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const strings = [...text.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]).filter((s) => /\s/.test(s) && /[A-Za-z]{3}/.test(s));
    for (const s of strings) {
      assert.ok(!/—|–/.test(s), `${path.basename(f)}: ${s}`);
    }
    if (f.endsWith('.swift') || f.endsWith('.kt')) {
      const userText = strings.filter((s) => !/^[a-z_.:/]+$/.test(s) && !s.includes('swift'));
      for (const s of userText) assert.ok(!/\blive\b/i.test(s), `${path.basename(f)} says "live": ${s}`);
    }
  }
});
