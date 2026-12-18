// The Rust conversion, and what the UI reports of it. Type, contrast and motion
import { expect, open, test } from "nsh/test";

const FIXTURE = ".fixtures";
const EMPTY = ".fixtures/empty";
const ALL_WEBP = ".fixtures/webp_only";
const BROKEN = "fixtures-broken";

let run = 0;
function outputDir(): string {
  return `/tmp/webpify-nsh-test-out/${++run}-${Date.now()}`;
}

type App = { texts(): string[] };

async function until(app: App, done: (text: string) => boolean, timeout = 30_000): Promise<string> {
  const deadline = Date.now() + timeout;
  let text = "";
  while (Date.now() < deadline) {
    text = app.texts().join("\n");
    if (done(text)) return text;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`condition never held; on screen:\n${text}`);
}

async function settle(app: App): Promise<void> {
  await until(app, (text) => !text.includes("CONVERTING") && !text.includes("STOPPING"), 60_000);
}

function summary(text: string): boolean {
  return !text.includes("CONVERTING") && text.includes("CONVERTED") && text.includes(" of ");
}

function scanned(text: string): boolean {
  return / files · /.test(text);
}

test("the UI renders before anything runs", async () => {
  const app = await open("./App.tsx");
  const text = app.texts().join("\n");
  expect(text).toContain("WEBPIFY");
  expect(text).toContain("QUALITY");
  expect(text).toContain("ADVANCED");
  expect(text).toContain("START");
});

test("converts the fixture folder and reports what it did", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  const text = await until(app, summary, 90_000);
  expect(text).toContain("3 of 3");
  expect(text).toContain("SAVED");
});

test("a finished run leads with the space it saved, not with 100%", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  const text = await until(app, summary, 90_000);
  expect(text).toContain("62%");
});

test("a finished run says how long it took", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  const text = await until(app, summary, 90_000);
  expect(text).toMatch(/TOOK|took/);
});

test("a file that fails says why, not just that it failed", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", BROKEN);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  await until(app, summary, 90_000);
  const text = await until(app, (t) => /decod|Format error/i.test(t), 10_000);
  expect(text).toContain("bad.jpg");
  await settle(app);
});

test("saving a report says it saved", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  await until(app, summary, 90_000);
  await app.press("text:CSV");
  const text = await until(app, (t) => t.includes("Report saved to"), 15_000);
  expect(text).toContain("webpify_report.csv");
  await settle(app);
});

test("no report is offered before a run finishes", async () => {
  const app = await open("./App.tsx");
  expect(app.texts().join("\n")).not.toContain("JSON");
});

test("the report label lines up with the export buttons", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1100, height: 861 });
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  await until(app, summary, 90_000);

  const label = app.layout("text:Save a report");
  const json = app.layout("text:JSON");
  expect(label).not.toBeNull();
  expect(json).not.toBeNull();
  const labelMiddle = label!.y + label!.height / 2;
  const buttonMiddle = json!.y + json!.height / 2;
  expect(Math.abs(labelMiddle - buttonMiddle)).toBeLessThan(0.5);
  await settle(app);
});

test("the log filter sits on the same line as its level and follow keys, and works", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1100, height: 861 });
  await app.type("label:Source folder", FIXTURE);
  await app.type("label:Output folder", outputDir());
  await app.press("id:start");
  await until(app, (t) => t.includes("Save a report") && t.includes(".fixtures/c.jpg"), 90_000);

  const filter = app.layout("id:log-filter");
  const all = app.layout("label:All");
  const follow = app.layout("id:log-follow");
  expect(filter).not.toBeNull();
  expect(all).not.toBeNull();
  expect(follow).not.toBeNull();
  expect(filter!.height).toBe(32);
  expect(follow!.height).toBe(32);
  const middle = filter!.y + filter!.height / 2;
  expect(Math.abs(middle - (all!.y + all!.height / 2))).toBeLessThan(0.5);
  expect(Math.abs(middle - (follow!.y + follow!.height / 2))).toBeLessThan(0.5);

  await app.type("id:log-filter", "b.png");
  let text = app.texts().join("\n");
  expect(text).toContain(".fixtures/b.png");
  expect(text).not.toContain(".fixtures/a.jpg");

  await app.clear("id:log-filter");
  await app.press("label:Error");
  text = app.texts().join("\n");
  expect(text).not.toContain(".fixtures/");
  expect(text).toContain("No lines match");
  await app.press("label:Info");
  expect(app.texts().join("\n")).toContain(".fixtures/c.jpg");

  await app.press("id:log-follow");
  expect(app.texts().join("\n")).toContain("PAUSED");
  await settle(app);
});

test("counting files says roughly how much space it would save", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  const text = await until(app, scanned, 20_000);
  expect(text).toContain("≈");
  expect(text).toMatch(/save/);
});

test("counting files leaves the folder alone", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", FIXTURE);
  const text = await until(app, scanned, 20_000);
  expect(text).toMatch(/3 files/);
  expect(text).not.toContain("CONVERTED");
});

test("an empty folder is answered too", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", EMPTY);
  const text = await until(app, scanned, 20_000);
  expect(text).toMatch(/0 files/);
});

test("counting a folder of only webp says so", async () => {
  const app = await open("./App.tsx");
  await app.type("label:Source folder", ALL_WEBP);
  const text = await until(app, (t) => /already WebP|Re-encode/i.test(t), 20_000);
  expect(text).toMatch(/already WebP/);
});

test("the size filter decides which files a run sees", async () => {
  const app = await open("./App.tsx", { storage: { "webpify.advanced": "1" } });
  await app.type("label:Source folder", FIXTURE);
  await until(app, scanned, 20_000);
  await app.type("label:Skip under", "35");
  await app.submit("label:Skip under");
  await app.press("label:Close");
  await app.press("id:recount");
  const text = await until(app, (t) => /1 files/.test(t), 20_000);
  expect(text).toMatch(/1 files/);
});

test("choosing a quality takes it out of lossless", async () => {
  const app = await open("./App.tsx");
  await app.press("text:LOSSLESS");
  await until(app, (t) => t.includes("No quality lost"), 10_000);
  await app.press("text:65");
  const text = await until(app, (t) => t.includes("Smallest files"), 10_000);
  expect(text).not.toContain("No quality lost");
});

test("switching to Delete asks before it can destroy originals", async () => {
  const app = await open("./App.tsx", { storage: { "webpify.advanced": "1" } });
  const seen: string[] = [];
  app.onDialog((dialog) => {
    seen.push(dialog.title ?? "");
    return "Keep originals";
  });
  await app.press("text:DELETE");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(seen.length).toBe(1);
  expect(seen[0]).toContain("Delete");
  expect(app.texts().join("\n")).not.toContain("Source files are removed");
});

test("the Advanced panel comes back the way it was left", async () => {
  const opened = await open("./App.tsx", { storage: { "webpify.advanced": "1" } });
  expect(opened.texts().join("\n")).toContain("THREADS");
  const closed = await open("./App.tsx", { storage: { "webpify.advanced": "0" } });
  expect(closed.texts().join("\n")).not.toContain("THREADS");
});

test("the folder keys sit on their fields and the quality and format pickers line up", async () => {
  const app = await open("./App.tsx", { width: 560, height: 420, platform: "windows" });
  for (const [fieldSelector, buttonSelector] of [
    ["label:Source folder", "label:Pick the source folder"],
    ["label:Output folder", "label:Pick the output folder"],
  ]) {
    const field = app.layout(fieldSelector);
    const button = app.layout(buttonSelector);
    expect(field).not.toBeNull();
    expect(button).not.toBeNull();
    expect(button!.height).toBe(32);
    const fieldMiddle = field!.y + field!.height / 2;
    const buttonMiddle = button!.y + button!.height / 2;
    expect(Math.abs(fieldMiddle - buttonMiddle)).toBeLessThan(0.5);
  }
  const quality = app.layout("label:65");
  const format = app.layout("label:WebP");
  expect(quality).not.toBeNull();
  expect(format).not.toBeNull();
  expect(Math.abs(quality!.y - format!.y)).toBeLessThan(0.5);
  expect(Math.abs(quality!.height - format!.height)).toBeLessThan(0.5);
});

test("the Advanced panel scrolls to its bottom option on a short window", async () => {
  const app = await open("./App.tsx", {
    width: 560,
    height: 420,
    platform: "windows",
    storage: { "webpify.advanced": "1" },
  });
  await app.setViewport(560, 420);
  const before = app.layout("label:Threads");
  expect(before).not.toBeNull();
  expect(before!.clipped).toBe(true);
  await app.scroll("id:advanced-scroll", 1000);
  const after = app.layout("label:Threads");
  expect(after!.clipped).toBe(false);
  const note = app.layout("text:Source files stay where they are.");
  expect(note!.clipped).toBe(false);
});
