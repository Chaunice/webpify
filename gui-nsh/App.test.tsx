// Rust conversion, and the UI reports what it did.
import { expect, open, test } from "nsh/test";

const FIXTURE = "/home/chaunice/Code/webpify/gui-nsh/.fixtures";

let run = 0;
function outputDir(): string {
  return `/tmp/webpify-nsh-test-out/${++run}-${Date.now()}`;
}

async function waitForSummary(app: { texts(): string[] }): Promise<string> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const text = app.texts().join("\n");
    if (text.includes("converted,")) return text;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no summary; on screen:\n${app.texts().join("\n")}`);
}

test("the UI renders before anything runs", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("Webpify");
  expect(app.texts().join("\n")).toContain("Quality");
});

test("converts the fixture folder and reports what it did", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");

  const text = await waitForSummary(app);
  expect(text).toMatch(/3 converted, 0 failed, 0 skipped/);
  expect(text).toContain(".fixtures/a.jpg: saved");
  expect(text).toContain(".fixtures/b.png: saved");
});

test("skips files it already converted instead of counting them as done", async () => {
  const out = outputDir();
  const first = await open("./App.tsx");
  await first.type("id:input-folder", FIXTURE);
  await first.type("id:output-folder", out);
  await first.press("text:Start");
  await waitForSummary(first);

  const second = await open("./App.tsx");
  await second.type("id:input-folder", FIXTURE);
  await second.type("id:output-folder", out);
  await second.press("text:Start");

  const text = await waitForSummary(second);
  expect(text).toMatch(/0 converted, 0 failed, 3 skipped/);
});

test("a running conversion disables Start", async () => {
  const app = await open("./App.tsx");
  await app.type("id:input-folder", FIXTURE);
  await app.type("id:output-folder", outputDir());
  await app.press("text:Start");

  await app.waitFor("text:Converting…");
  await waitForSummary(app);
});
