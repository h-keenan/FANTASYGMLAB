import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Runs scripts/check_verdict_colors.mjs so a local `npm test` catches a hard-coded verdict or probability colour.
describe("verdict colour guard", () => {
  const script = path.resolve(__dirname, "../../../scripts/check_verdict_colors.mjs");
  it("passes on the tree", () => {
    expect(execFileSync("node", [script], { encoding: "utf8", stdio: "pipe" })).toContain("passed");
  });
  it("flags a hard-coded red on a win-probability line", () => {
    const run = (text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText("x.tsx", ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    expect(run('style={{ color: winPercent < 30 ? "var(--color-danger)" : "x" }}')).toHaveLength(1);
    expect(run('const tone = winPercent >= 55 ? "success" : "accent";')).toHaveLength(1);
    expect(run("color={probabilityColorVar(p)}")).toHaveLength(0);
    // The GM Plan "-747": a negative trade gain toned "danger" and an injury-driven red stripe, neither using a verdict word.
    expect(run('tone: input.gain > 0 ? "success" : input.gain < 0 ? "danger" : "muted",')).toHaveLength(1);
    expect(run('const gainColor = gain > 0 ? colors.success : gain < 0 ? colors.danger : colors.textSecondary;')).toHaveLength(1);
    expect(run('const accent = injuryDisplay ? "var(--color-danger)" : "var(--color-accent)";')).toHaveLength(1);
    expect(run("tone: bandCompactTone(deltaBand(input.gain)),")).toHaveLength(0);
    // Trade History "-12 pts" in red and its red verdict stripe (2026-11-17).
    expect(run('{ key: "pts", tone: netPts > 0 ? "success" : netPts < 0 ? "danger" : undefined }')).toHaveLength(1);
    expect(run("const accent = verdict ? verdictToneColorVar(verdict) : outcomeToneColorVar(o);")).toHaveLength(1);
    // Grade tone maps: risk / decline mapped to a red token (the old managerTendencies / sharedTrades maps) fail; amber passes.
    expect(run('  if (tone === "risk") return "var(--color-danger)";')).toHaveLength(1);
    const runAs = (file: string, text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText(${JSON.stringify(file)}, ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    // In a grade-tone file even the "danger" slug is a red verdict (old mobile sharedTrades / managerTendencies maps).
    expect(runAs("mobile/src/lib/sharedTrades.ts", "  if (grade === 'DECLINE') return 'danger';")).toHaveLength(1);
    expect(runAs("mobile/src/lib/managerTendencies.ts", "  if (tone === 'risk') return 'danger';")).toHaveLength(1);
    expect(runAs("mobile/src/lib/sharedTrades.ts", "  return toneToken(grade.toLowerCase());")).toHaveLength(0);
    expect(run("const HEADLINE_COLOR = { decline: colors.danger };")).toHaveLength(1);
    expect(run('  if (tone === "risk") return "var(--color-warning)";')).toHaveLength(0);
    expect(run("const t = toneToken(tone);")).toHaveLength(0);
    // The trade picker header "You send" dot was red: tone "danger" mapped to the red token on a line that never said "You send".
    const scanTrade = (text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText("TradePickerSheet.tsx", ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    expect(scanTrade('const toneColor = tone === "danger" ? "var(--color-danger)" : "var(--color-success)";')).toHaveLength(1);
    expect(scanTrade("backgroundColor: tone === 'danger' ? colors.danger : colors.successBright }")).toHaveLength(1);
    expect(scanTrade("const dot = side === 'send' ? colors.danger : colors.success;")).toHaveLength(1);
    expect(scanTrade('const toneColor = sideDotColor(tone);')).toHaveLength(0);
    // The "You send" dot of the shared TradeScale was pink/red (a quoted var(--color-danger) slipped past the Give rule).
    expect(run('background: side === "give" ? "var(--color-danger)" : "var(--color-success)"')).toHaveLength(1);
    expect(run('background: side === "give" ? "var(--color-text-muted)" : "var(--color-success)"')).toHaveLength(0);
  });

  it("flags a usage / role-flag / cold-streak / workload negative drawn red (audit C10)", () => {
    const scanAs = (file: string, text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText(${JSON.stringify(file)}, ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    // The old shapes: each was red and must fail.
    expect(scanAs("x.tsx", "color={rising ? colors.success : colors.danger}")).toHaveLength(1);
    expect(scanAs("x.tsx", "const tint = flag.tone === 'positive' ? colors.success : colors.danger;")).toHaveLength(1);
    expect(scanAs("x.tsx", '<span className={`pqv-chip pqv-chip--${flag.tone === "positive" ? "positive" : "danger"}`}>')).toHaveLength(1);
    expect(scanAs("x.tsx", "if (tone === 'negative') return colors.danger;")).toHaveLength(1);
    expect(scanAs("x.tsx", 'if (tone === "negative") return "var(--color-danger)";')).toHaveLength(1);
    expect(scanAs("x.tsx", "    cooling: colors.danger,")).toHaveLength(1);
    expect(scanAs("x.tsx", 'return (streak ?? "").startsWith("W") ? "success" : "danger";')).toHaveLength(1);
    expect(scanAs("lib/usageTrendPresentation.ts", "  if (highConfidence) return 'danger';")).toHaveLength(1);
    // The fixed shapes pass.
    expect(scanAs("x.tsx", "color={rising ? colors.success : toneColor(colors, 'negative')}")).toHaveLength(0);
    expect(scanAs("x.tsx", 'if (tone === "negative") return toneColorVar("negative");')).toHaveLength(0);
    expect(scanAs("x.tsx", "    cooling: colors.warning,")).toHaveLength(0);
    expect(scanAs("lib/usageTrendPresentation.ts", "  if (highConfidence) return 'warning';")).toHaveLength(0);
  });

  it("flags a negative age factor / falling usage trend drawn red in the player profile files", () => {
    const scanAs = (file: string, text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText(${JSON.stringify(file)}, ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    const f = "screens/PlayerDetailScreen.tsx";
    expect(scanAs(f, "const tint = rounded > 0 ? colors.successBright : rounded < 0 ? colors.danger : colors.textSecondary;")).toHaveLength(1);
    expect(scanAs(f, "const tintMuted = rising ? colors.successMuted : colors.dangerMuted;")).toHaveLength(1);
    expect(scanAs(f, "const tint = rounded > 0 ? colors.successBright : rounded < 0 ? colors.deltaDown : colors.textSecondary;")).toHaveLength(0);
    expect(scanAs(f, "const tintMuted = rising ? colors.successMuted : colors.warningMuted;")).toHaveLength(0);
  });

  it("flags a red tier / grade / team / delta-down token and a tier or grade mapped to danger (colour with meaning)", () => {
    const tokens = (file: string, text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanTokenText(${JSON.stringify(file)}, ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    // Red tokens fail.
    expect(tokens("web-next/src/app/globals.css", "  --color-tier-elite: #ef4444;")).toHaveLength(1);
    expect(tokens("web-next/src/app/globals.css", "  --color-grade-f: #b91c1c;")).toHaveLength(1);
    expect(tokens("web-next/src/app/globals.css", "  --color-delta-down: #dc2626;")).toHaveLength(1);
    expect(tokens("mobile/src/theme.ts", "  gradeF: '#ff3b30',")).toHaveLength(1);
    expect(tokens("mobile/src/lib/playerTier.ts", "  { tierId: 'elite', color: '#EF4444' },")).toHaveLength(1);
    expect(tokens("web-next/src/lib/teamColors.ts", '  KC: "#E31837",')).toHaveLength(1);
    expect(tokens("web-next/src/components/Chip.tsx", "const gradeColor = bad ? colors.danger : colors.gradeA;")).toHaveLength(1);
    // The approved ramps and the rose-mauve red-team tint pass.
    expect(tokens("web-next/src/app/globals.css", "  --color-tier-generational: #7ff5c9;")).toHaveLength(0);
    expect(tokens("web-next/src/app/globals.css", "  --color-grade-f: #8793a3;")).toHaveLength(0);
    expect(tokens("web-next/src/app/globals.css", "  --color-delta-down: #f59e0b;")).toHaveLength(0);
    expect(tokens("web-next/src/lib/teamColors.ts", '  KC: "hsl(338 26% 58%)",')).toHaveLength(0);
    // Position colours (TE is orange-red-adjacent in light) are not a tier / grade / team token.
    expect(tokens("mobile/src/theme.ts", "  TE: '#C2410C',")).toHaveLength(0);
  });

  it("flags a red sim team crest colour (phase 2 red cleanup)", () => {
    const scan = (text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanTokenText("web-next/src/lib/simCrest.ts", ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    expect(scan('  ["#b91c1c", "#f8fafc"],')).toHaveLength(1); // the old red "S" crest
    expect(scan('  ["#c2410c", "#1e293b"],')).toHaveLength(1); // the old orange-red "A" crest
    expect(scan('  ["#9f1239", "#fda4af"],')).toHaveLength(1);
    expect(scan('  ["#b0788c", "#f8fafc"],')).toHaveLength(0); // dusty rose
    expect(scan('  ["#b7791f", "#1e293b"],')).toHaveLength(0); // amber
  });

  it("flags a red sim loss / elimination / drop / long shot (sim red cleanup, 2026-12-04)", () => {
    const scanAs = (file: string, text: string) =>
      JSON.parse(
        execFileSync(
          "node",
          ["-e", `import(${JSON.stringify(script)}).then((m) => console.log(JSON.stringify(m.scanText(${JSON.stringify(file)}, ${JSON.stringify(text)}))))`],
          { encoding: "utf8" },
        ),
      ) as string[];
    const f = "web-next/src/components/SimRecapStory.tsx";
    // The recap result page: a loss tone mapped to danger, the Home matchup tint, the "Dropping" label, the Lost badge, a losing streak.
    expect(scanAs("web-next/src/lib/simGame.ts", '  if (result === "loss") return "danger";')).toHaveLength(1);
    expect(scanAs("web-next/src/lib/simRecapStory.ts", 'headline: "Loss", sub: "", tone: "danger", trophy: false')).toHaveLength(1);
    expect(scanAs("web-next/src/components/SimGameHome.tsx", 'const tint = win ? "var(--color-success)" : lose ? "var(--color-danger)" : "x";')).toHaveLength(1);
    expect(scanAs(f, '<span style={{ color: "var(--color-danger)" }}>Dropping</span>')).toHaveLength(1);
    expect(scanAs(f, '<SimToneBadge label={w.ok ? "Won" : "Lost"} tone={w.ok ? "success" : "danger"} />')).toHaveLength(1);
    expect(scanAs("mobile/src/components/SimToControl.tsx", "color: w.result === 'l' ? colors.danger : colors.textPrimary")).toHaveLength(1);
    expect(scanAs("web-next/src/lib/simGame.ts", '  if (first === "L") return "danger";')).toHaveLength(1);
    expect(scanAs("web-next/src/lib/simGame.ts", '    case "eliminated":\n      return "danger";')).toHaveLength(1);
    expect(scanAs("web-next/src/lib/simGame.ts", '    case "out":\n    case "eliminated":\n      return "danger";')).toHaveLength(1);
    expect(scanAs("web-next/src/components/SimHomeParts.tsx", "const band = bandSimTone(percentBand(pct));")).toHaveLength(1);
    // Slate / amber / the no-red helper pass; an injury keeps its alert tone.
    expect(scanAs("web-next/src/lib/simGame.ts", '  if (result === "loss") return "muted";')).toHaveLength(0);
    expect(scanAs(f, '<span style={{ color: "var(--color-text-secondary)" }}>Dropping</span>')).toHaveLength(0);
    expect(scanAs(f, "const band = bandSimNoRedTone(percentBand(pct));")).toHaveLength(0);
    expect(scanAs("web-next/src/components/SimGameRecap.tsx", '<SimToneBadge label="Your team" tone="danger" /> // injury')).toHaveLength(0);
    // Outside the sim files the rule does not apply.
    expect(scanAs("web-next/src/lib/injuryTone.ts", '  if (result === "loss") return "danger";')).toHaveLength(0);
  });
});
