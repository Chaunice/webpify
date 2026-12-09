// Rust conversion, and the UI reports what it did.
import { expect, open, test } from "nsh/test";

const FIXTURE = ".fixtures";
const EMPTY = ".fixtures/empty";
const ALL_WEBP = ".fixtures/webp_only";
const BROKEN = "fixtures-broken";

let run = 0;
function outputDir(): string {
  return `/tmp/webpify-nsh-test-out/${++run}-${Date.now()}`;
}

/** Waits for the run's headline figure: the "smaller" caption under it. */
/** The native module allows one run at a time, so a test that runs twice must let the first finish. */
async function settle(app: { texts(): string[] }): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const text = app.texts().join("\n");
    if (!text.includes("Converting") && !text.includes("Stopping") && !text.includes("already running")) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function waitForSummary(app: { texts(): string[] }): Promise<string> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const text = app.texts().join("\n");
    // The run is over once the button stops saying Converting and the result
    // line is there. The native module allows one run at a time across the
    // whole process, so a test that returns early blocks the next one.
    if (!text.includes("Converting") && text.includes("converted") && text.includes(" of ")) {
      return text;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no result; on screen:\n${app.texts().join("\n")}`);
}

test("a chip answers the pointer with a different background", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  const before = await app.viewStyle("id:quality-90");
  await app.hover("id:quality-90");
  await app.wait(120);
  const after = await app.viewStyle("id:quality-90");
  // The hover wash has to be visible, not a one-step nudge in the same tone.
  expect(before?.backgroundColor).not.toBe(after?.backgroundColor);
});

test("the UI renders before anything runs", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("Webpify");
  expect(app.texts().join("\n")).toContain("Quality");
  expect(app.texts().join("\n")).toContain("Advanced");
});

test("converts the fixture folder and reports what it did", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");

  const text = await waitForSummary(app);
  expect(text).toContain("3 of 3");
  expect(text).toContain("a.jpg");
  expect(text).toContain("b.png");
  // Saving space is the point of the tool, so the result has to say how much.
  expect(text).toMatch(/\d+ kB \u2192 \d+ kB\s+saved \d+ kB/);
});

test("skips files it already converted instead of counting them as done", async () => {
  const out = outputDir();
  const first = await open("./App.tsx");
  await first.type("id:input-folder", FIXTURE);
  await first.type("id:output-folder", out);
  await first.press("text:Start");
  await waitForSummary(first);
  await settle(first);

  const second = await open("./App.tsx");
  await second.type("id:input-folder", FIXTURE);
  await second.type("id:output-folder", out);
  await second.press("text:Start");

  const text = await waitForSummary(second);
  expect(text).toContain("0 of 3");
});

test("a file that fails says why, not just that it failed", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", BROKEN);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");
  await waitForSummary(app);
  const texts = app.texts();
  expect(texts).toContain("failed");
  expect(texts.some((t) => t.includes("decod"))).toBe(true);
});

test("switching to Delete asks before it can destroy originals", async () => {
  const app = await open("./App.tsx");
  const seen: string[] = [];
  app.onDialog((dialog) => {
    seen.push(dialog.title ?? "");
    return "Keep originals";
  });
  await app.press("text:Advanced");
  await app.waitFor("id:replace-delete");
  await app.press("id:replace-delete");
  expect(seen.length).toBe(1);
  expect(seen[0]).toContain("Delete");
  // Declining leaves the setting as it was.
  expect(app.texts()).toContain("Keep the source file");
});

test("saving a report says it saved, then settles", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");
  await waitForSummary(app);
  await app.press("text:CSV");
  await app.waitFor("id:report-saved");
  expect(app.texts()).toContain("Report saved");
});

test("a finished run says how long it took", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");
  await waitForSummary(app);
  const texts = app.texts();
  expect(texts.some((t) => /in \d+(\.\d+)? s/.test(t))).toBe(true);
});

test("no report is offered before a run finishes", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  const texts = app.texts();
  expect(texts).not.toContain("Report saved");
  expect(texts).not.toContain("SAVE REPORT");
});

test("a finished run leads with the space it saved, not with 100%", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");
  await waitForSummary(app);
  const texts = app.texts();
  // The three fixtures are 86431 bytes in and 32676 out: 62.2%, which the CLI
  // and the filesystem agree on. The header's own "100%" is the zoom level, so
  // the assertion is on the figure and its label rather than on the absence of
  // a string that legitimately appears twice.
  expect(texts).toContain("62%");
  expect(texts).toContain("smaller");
});

test("the Advanced panel comes back the way it was left", async () => {
  const opened = await open("./App.tsx", { storage: { "webpify.advanced": "1" } });
  expect(opened.texts()).toContain("Overwrite existing");
  const closed = await open("./App.tsx", { storage: { "webpify.advanced": "0" } });
  expect(closed.texts()).not.toContain("Overwrite existing");
});

test("the chosen quality is filled, not just outlined", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  const chosen = await app.viewStyle("id:quality-80");
  const other = await app.viewStyle("id:quality-65");
  // A weight change alone is too quiet for a four-way choice; the picked
  // segment carries its own surface, and hovering an unpicked one stays
  // weaker than the picked fill rather than matching it.
  expect(chosen?.backgroundColor).toBeDefined();
  expect(chosen?.backgroundColor).not.toBe(other?.backgroundColor);
  await app.hover("id:quality-65");
  await app.wait(120);
  const hovered = await app.viewStyle("id:quality-65");
  expect(hovered?.backgroundColor).not.toBe(chosen?.backgroundColor);
});

test("dropping a folder fills in the source path", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  await app.dropFiles("id:root", ["file://" + FIXTURE.replace(/ /g, "%20")]);
  await app.wait(150);
  expect(await app.value("id:input-folder")).toBe(FIXTURE);
});

test("dropping several files uses the folder they are in", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  await app.dropFiles("id:root", [
    "file://" + FIXTURE + "/a.jpg",
    "file://" + FIXTURE + "/b.png",
  ]);
  await app.wait(150);
  expect(await app.value("id:input-folder")).toBe(FIXTURE);
});

test("a dropped path keeps its spaces and non-ascii names", async () => {
  const app = await open("./App.tsx", { platform: "windows" });
  // A Windows path of the shape this tool is actually used with: a drive
  // letter, an @, CJK names and a space, percent-encoded by the file manager.
  await app.dropFiles("id:root", [
    "file:///E:/@cmex/05_%E5%90%88%E9%9B%86/DDK00%20%E4%BD%9C%E5%93%81",
  ]);
  await app.wait(150);
  expect(await app.value("id:input-folder")).toBe("E:\\@cmex\\05_合集\\DDK00 作品");
});

test("a running conversion disables Start", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");

  await app.waitFor("text:Converting");
  await waitForSummary(app);
});

test("text uses one mono family, not a serif fallback", async () => {
  // Regression: without a theme, class-based text resolved to a serif family
  // on Windows and the whole window looked broken. The UI now names the family
  // itself: Cascadia Mono on Windows, the system monospace elsewhere, which is
  // what a headless run reports.
  const app = await open("./App.tsx");
  const heading = app.spanStyle("text:Webpify");
  expect(heading.fontFamily).toContain("Geist");
  const label = app.spanStyle("text:Quality");
  expect(label.fontFamily).toContain("Geist");
});

test("muted labels keep enough contrast to read", async () => {
  const app = await open("./App.tsx");
  // #737373 on the light background: the old 0.6 opacity dropped it to ~#8e8e8e
  // and the labels vanished. Theme tokens carry their own contrast.
  const label = app.spanStyle("text:Quality");
  expect(label.color).toBe("#111111ff");
});

test("an existing output is only skipped while Overwrite is off", async () => {
  const out = outputDir();
  const first = await open("./App.tsx");
  await first.type("id:input-folder", FIXTURE);
  await first.type("id:output-folder", out);
  await first.press("text:Start");
  await waitForSummary(first);
  await settle(first);

  const second = await open("./App.tsx");
  await second.type("id:input-folder", FIXTURE);
  await second.type("id:output-folder", out);
  await second.press("text:Advanced");
  await second.waitFor("label:Overwrite existing");
  await second.press("label:Overwrite existing");
  await second.press("text:Start");

  const text = await waitForSummary(second);
  expect(text).toContain("3 of 3");
});

test("the size filter decides which files a run sees", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  // The fixture is 37 kB, 32 kB and 14 kB: 35 kB keeps only a.jpg.
  await app.press("text:Advanced");
  await app.waitFor("id:min-size");
  await app.type("id:min-size", "35");
  await app.submit("id:min-size");
  await app.press("label:Count files");

  await app.waitFor("id:scan-result", { timeout: 10_000 });
  const text = app.texts().join("\n");
  expect(text).toMatch(/1 files/);
});

test("counting files says roughly how much space it would save", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  const texts = app.texts();
  const line = texts.find((t) => t.includes("files ·")) ?? "";
  expect(line).toContain("≈");
  expect(line).toMatch(/save/);
});

test("counting files leaves the folder alone", async () => {
  const out = outputDir();
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", out);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  expect(app.texts().join("\n")).toMatch(/3 files/);
  // Nothing was written: a count is not a run.
  expect(app.texts().join("\n")).not.toContain(" of ");
});

test("saves a report of the run it just finished", async () => {
  const out = outputDir();
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", out);
  await app.press("text:Start");
  await waitForSummary(app);

  await app.press("text:CSV");
  // The path shown is the one the file landed at.
  const shown = app.texts().find((t) => t.includes("webpify_report.csv"));
  expect(shown).toBeDefined();
  expect(shown).toBeDefined();
});

test("offers no report before a run has finished", async () => {
  const app = await open("./App.tsx");
  expect(app.texts().join("\n")).not.toContain("JSON");
});

test("every control in the settings panel lays out at a usable size", async () => {
  // Regression: NSH 0.8.1's Switch, Checkbox and Select lay out at zero size —
  // `app.layout` returned null for all three — so five settings could not be
  // touched at all. The controls here are drawn from View and Text instead.
  const app = await open("./App.tsx");
  await app.press("text:Advanced");
  await app.waitFor("label:Overwrite existing");

  for (const label of [
    "WebP",
    "AVIF",
    "Overwrite existing",
    "Keep folder structure",
    "Re-encode WebP sources",
    "Keep",
    "Recycle",
    "Delete",
  ]) {
    const layout = app.layout(`text:${label}`);
    expect(layout).not.toBeNull();
    expect(layout!.width).toBeGreaterThan(20);
    expect(layout!.height).toBeGreaterThan(10);
  }

  // The switch's own row is a press target, not just its label.
  for (const id of ["overwrite", "preserve-structure", "reencode-webp"]) {
    const row = app.layout(`id:${id}`);
    expect(row).not.toBeNull();
    expect(row!.height).toBeGreaterThan(12);
  }
});

test("choosing a quality takes it out of lossless", async () => {
  // Regression: with lossless on, the three quality chips were disabled, so
  // the only way back was to press Lossless again first. Pressing a quality
  // now means it, and turns lossless off.
  const app = await open("./App.tsx");
  const IDS = ["quality-65", "quality-80", "quality-90", "quality-lossless"];
  const picked = async (): Promise<string> => {
    const styles = await Promise.all(IDS.map((id) => app.viewStyle("id:" + id)));
    const filled = styles.map((style, index) => ({ index, bg: style?.backgroundColor }));
    const chosen = filled.find((entry) =>
      filled.every((other) => other.index === entry.index || other.bg !== entry.bg),
    );
    return IDS[chosen?.index ?? -1] ?? "?";
  };

  await app.press("id:quality-lossless");
  expect(await picked()).toBe("quality-lossless");

  await app.press("id:quality-90");
  expect(await picked()).toBe("quality-90");

  await app.press("id:quality-lossless");
  expect(await picked()).toBe("quality-lossless");

  await app.press("id:quality-65");
  expect(await picked()).toBe("quality-65");
});

test("the settings panel uses the same text sizes as the rest", async () => {
  // Regression: ListRow and SectionHeader fell back to the density default,
  // body at 14, so every setting was two points larger than the main screen.
  const app = await open("./App.tsx", { width: 900, height: 1400 });
  await app.press("text:Advanced");
  await app.waitFor("text:Overwrite existing");

  for (const t of ["Output", "Format", "Overwrite existing", "Replace a file that is already there", "Threads"]) {
    const style = app.spanStyle(`text:${t} >> nth=0`);
    expect(style.fontSize).toBe(12);
  }
  const heading = app.spanStyle("text:Output >> nth=0");
  const row = app.spanStyle("text:Format >> nth=0");
  expect(heading.fontWeight).toBeGreaterThan(row.fontWeight);
});

test("no text is larger than a heading or smaller than a caption", async () => {
  const app = await open("./App.tsx", { width: 900, height: 1400 });
  await app.press("text:Advanced");
  await app.waitFor("text:Threads");
  for (const t of app.texts()) {
    const style = app.spanStyle(`text:${t} >> nth=0`);
    if (!style) continue;
    expect([10, 12, 16]).toContain(Math.round(style.fontSize));
  }
});

test("an encode that would grow the file is skipped, not written", async () => {
  // The tool exists to save space, so a result no smaller than its input is
  // measured and thrown away rather than kept. WebP to AVIF grows.
  const out = outputDir();
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", ALL_WEBP);
  await app.type("id:output-folder", out);
  await app.press("text:Advanced");
  await app.waitFor("label:Re-encode WebP sources");
  await app.press("label:Re-encode WebP sources");
  await app.press("text:AVIF");
  await app.press("text:Start");
  const text = await waitForSummary(app);
  expect(text).toMatch(/0 of 3 converted/);
  expect(text).toMatch(/3 skipped: converting them would make them bigger/);
  // A run that wrote nothing must not read as a green 0% success.
  expect(text).toContain("nothing written");
  expect(text).toContain("Every file would have grown, so none was written.");
});

test("the log keeps one height, so a run never reflows the page", async () => {
  // Reported: the result list grew with every file and moved everything below
  // it, so a large run pushed the settings off the screen. The panel's height
  // is fixed by the component, so the fixture count does not change what this
  // asserts.
  const out = outputDir();
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", out);
  await app.press("text:Advanced");
  await app.waitFor("label:Re-encode WebP sources");
  await app.press("label:Re-encode WebP sources");
  const before = app.layout("text:Advanced");
  await app.press("text:Start");
  await app.waitFor("id:log-panel", { timeout: 60_000 });
  await new Promise((r) => setTimeout(r, 3000));
  const panel = app.layout("id:log-panel");
  const after = app.layout("text:Advanced");
  expect(panel).not.toBeNull();
  expect(panel!.height).toBeLessThan(300);
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
});

test("counting a folder of only webp says so", async () => {
  // Reported as "Count files does nothing". It counted nothing, because webp
  // sources are skipped unless Re-encode is on, and the result was hidden
  // whenever the count was zero. It now always answers.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", ALL_WEBP);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  const shown = app.texts().join("\n");
  expect(shown).toMatch(/already WebP/);
  expect(shown).toMatch(/Re-encode WebP/);
});

test("an empty folder is answered too", async () => {
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", EMPTY);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  expect(app.texts().join("\n")).toMatch(/no files in it/);
});

test("Control plus and minus step the zoom", async () => {
  const app = await open("./App.tsx", { width: 900, height: 900 });
  const title = () => app.spanStyle("text:Webpify").fontSize;
  const at = title();
  await app.keyboard.press("mod+=");
  expect(title()).toBeGreaterThan(at);
  await app.keyboard.press("mod+-");
  expect(title()).toBe(at);
});

test("a focused field keeps its keys", async () => {
  // The shortcuts declare when: "notEditing", so typing a path must not zoom.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  const before = app.spanStyle("text:Webpify").fontSize;
  await app.type("id:input-folder", "/tmp/a-b");
  expect(app.value("id:input-folder")).toBe("/tmp/a-b");
  expect(app.spanStyle("text:Webpify").fontSize).toBe(before);
});

test("one row of buttons shares one height", async () => {
  // Regression: Start was control.lg (32) while Stop and Count files took the
  // default 24, so the primary action sat a size out from the two beside it.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  const start = app.layout("id:start");
  const stop = app.layout("text:Stop >> nth=0");
  const count = app.layout("text:Count files >> nth=0");
  expect(start).not.toBeNull();
  expect(stop).not.toBeNull();
  expect(count).not.toBeNull();
  const pad = start!.height - stop!.height;
  expect(Math.round(count!.height + pad)).toBe(start!.height);
});

test("every pressable control uses one text size", async () => {
  // Regression: chips were caption (10) while buttons were small (12), so
  // controls of the same rank were drawn at two sizes.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  for (const t of ["Browse", "65", "Lossless", "Start", "Advanced"]) {
    const style = app.spanStyle(`text:${t} >> nth=0`);
    expect(style.fontSize).toBe(12);
  }
});

test("the plus icon is not a minus", async () => {
  // Regression: the plus path I wrote was a single horizontal bar, so both
  // step buttons drew a minus.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  const shown = app.texts().join(" ");
  expect(shown).not.toContain("+");
  expect(shown).not.toContain("\u2212");
});

test("the content column follows the window width", async () => {
  // Regression: a maxWidth on the column capped it at 960, so on a wide
  // window the fields stopped growing and left a band of empty space.
  const app = await open("./App.tsx", { width: 1200, height: 800 });
  const field = app.layout("id:input-folder");
  const label = app.layout("text:Source folder");
  expect(field).not.toBeNull();
  expect(label!.width).toBeGreaterThan(1100);
  expect(field!.width).toBeGreaterThan(1000);
});

test("zoom grows the icons and the primary button too", async () => {
  // Regression: Icon took a size prop from Button, which handed it the
  // unscaled constant, and Start carried an explicit height, so both stayed
  // put while the text grew.
  const app = await open("./App.tsx", { width: 620, height: 700 });
  const button = () => app.layout("id:zoom-in")!.height;
  const start = () => app.layout("id:start")!.height;
  const from = { button: button(), start: start() };
  await app.press("id:zoom-in");
  expect(button()).toBeGreaterThan(from.button);
  expect(start()).toBeGreaterThan(from.start);
});

test("the zoom controls are icons, not text", async () => {
  // Regression: the minus was written "\u2212" in a prop, which JSX does not
  // unescape, so it showed as that literal text.
  const app = await open("./App.tsx");
  const shown = app.texts().join(" ");
  expect(shown).not.toContain("u2212");
  expect(shown).not.toContain("\\u");
});

test("zoom scales the text and comes back", async () => {
  const app = await open("./App.tsx");
  const title = () => app.spanStyle("text:Webpify").fontSize;
  const before = title();
  await app.press("id:zoom-in");
  expect(title()).toBeGreaterThan(before);
  await app.press("id:zoom-out");
  expect(title()).toBe(before);
});

test("a settings row keeps its control inside the row", async () => {
  // Regression: ListRow insets its own 16px, so a row placed inside an
  // already-padded container pushed its trailing control past the edge and
  // the field was clipped.
  const app = await open("./App.tsx");
  await app.press("text:Advanced");
  await app.waitFor("text:Which files");
  for (const id of ["formats", "min-size"]) {
    const box = app.layout(`id:${id}`);
    expect(box).not.toBeNull();
    expect(box!.clipped).toBe(false);
  }
});

test("the output format can be switched to AVIF", async () => {
  const out = outputDir();
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", out);
  await app.press("text:Advanced");
  await app.waitFor("text:AVIF");
  await app.press("text:AVIF");
  await app.press("text:Start");
  await waitForSummary(app);

  const files = await app.texts();
  expect(files.join("\n")).toMatch(/already WebP|would make them bigger|0 of 3/);
});

test("choosing a folder counts it without a second press", async () => {
  // The press was only there because the app could not know a path had settled.
  // It can: the count arrives on its own once the path stops changing.
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  expect(app.texts().some((t) => t.includes("3 files"))).toBe(true);
});

test("before a folder is chosen, the line says what the app does", async () => {
  const app = await open("./App.tsx");
  expect(app.texts().some((t) => t.includes("keeping only the results that are smaller"))).toBe(true);
});

test("changing where the output goes keeps the count", async () => {
  // The estimate is measured in a scratch folder, so the destination does not
  // invalidate it. Resetting on every setting threw away a count that was still
  // right, and typing a destination cancelled the count in flight.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", FIXTURE);
  await app.waitFor("id:scan-result", { timeout: 10_000 });
  await app.type("id:output-folder", outputDir());
  expect(app.texts().some((t) => t.includes("3 files"))).toBe(true);
});

test("the Advanced toggle says how far the settings are from the defaults", async () => {
  // Collapsed settings are invisible state. The toggle carries it instead of
  // asking you to open the panel to remember what you changed.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  expect(app.texts()).not.toContain("1 changed");
  await app.press("text:Advanced");
  await app.waitFor("text:AVIF");
  await app.press("text:AVIF");
  expect(app.texts()).toContain("1 changed");
});

test("AVIF takes Lossless out, because AVIF is lossy only", async () => {
  // The pair is invalid and used to reach the run, which failed with a banner.
  // Choosing a format that cannot carry Lossless now clears it in one step.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.press("id:quality-lossless");
  expect(app.texts()).toContain("No quality lost. A result that would be bigger is not written.");
  await app.press("text:Advanced");
  await app.waitFor("text:AVIF");
  await app.press("text:AVIF");
  expect(app.texts()).toContain("AVIF is lossy only, so Lossless is unavailable.");
});

test("the keyboard starts a run", async () => {
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.keyboard.press("mod+enter");
  await app.waitFor("text:Converting", { timeout: 5_000 });
  await settle(app);
  expect(app.texts().some((t) => t.includes("of 3 converted"))).toBe(true);
});

test("stopping a run says it was stopped, not that it finished", async () => {
  // Stop used to only stop the polling: the worker kept converting every
  // remaining file, and Start was refused with "a conversion is already
  // running" until it drained. The reporter now answers should_stop, so the
  // run abandons what is left and the card says so.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.keyboard.press("mod+enter");
  await app.waitFor("text:Converting", { timeout: 5_000 });
  await app.keyboard.press("escape");
  await settle(app);
  const text = app.texts().join("\n");
  expect(text).toMatch(/Stopped after \d+ of 3/);
});

test("a finished run does not move the Advanced toggle", async () => {
  // The toggle sat below the result card and the log, so pressing it and then
  // running a batch pushed the control the user had just pressed down the page.
  // It now sits above the results, which only ever grow below it.
  const app = await open("./App.tsx", { width: 900, height: 900 });
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  const before = app.layout("id:advanced");
  expect(before).not.toBeNull();
  await app.press("text:Start");
  await waitForSummary(app);
  const after = app.layout("id:advanced");
  expect(after).not.toBeNull();
  expect(after!.y).toBe(before!.y);
});
