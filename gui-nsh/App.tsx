import { effect, keymap, mount, signal, View, List, Scroll, windowSize } from "nsh";
import type { JSX } from "nsh/types";
import "./ui/fonts";
import { Window, displays } from "nsh/desktop";
import { AlertDialog } from "nsh/base";
import { Convert, Picker, Options, Progress, Scan, LogEntry } from "webpify-native";
import { Button } from "./ui/button";
import { Chip } from "./ui/chip";
import { Segmented } from "./ui/segmented";
import { Field, FormField } from "./ui/input";
import { ToggleSwitch } from "./ui/selection";
import { Card, Separator } from "./ui/surface";
import { ListRow, SectionHeader } from "./ui/list-row";
import { foldNext } from "./ui/motion";
import { persistedFlag } from "./ui/persist";
import { folderOf, fromFileUrl } from "./ui/paths";
import { STEPS_MAX, STEPS_MIN, cycleZoom, cycleZoomBack, loadZoom, wheelZoom, zoom, zoomLabel } from "./ui/zoom";
import { Icon } from "./ui/icon";
import { Caption, Label } from "./ui/text";
import { colors, row } from "./ui/theme";
import { control, field, icon, log, space, weight } from "./ui/tokens";
import * as glyph from "./ui/icons";

const PRESETS = [65, 80, 90];

const DEFAULTS: Options = {
  input: "",
  output: "",
  quality: 80,
  lossless: false,
  format: "webp",
  formats: "",
  minSize: 0,
  maxSize: 0,
  overwrite: false,
  preserveStructure: true,
  reencodeWebp: false,
  threads: 0,
  replaceInput: "off",
};

function qualityHint(s: Options): string {
  if (s.format === "avif") return "AVIF is lossy only, so Lossless is unavailable.";
  if (s.lossless) return "No quality lost. A result that would be bigger is not written.";
  if (s.quality >= 90) return "Closest to the original. Saves least.";
  if (s.quality >= 80) return "Balanced. The default.";
  return "Smallest files. Fine detail goes soft on photos.";
}

const ADVANCED_KEYS = [
  "format",
  "formats",
  "minSize",
  "maxSize",
  "overwrite",
  "preserveStructure",
  "reencodeWebp",
  "threads",
  "replaceInput",
] as const;

const AFFECTS_SCAN: readonly string[] = [
  "input",
  "quality",
  "lossless",
  "format",
  "formats",
  "minSize",
  "maxSize",
  "reencodeWebp",
];

function changedSettings(s: Options): number {
  return ADVANCED_KEYS.filter((key) => s[key] !== DEFAULTS[key]).length;
}

function freshScan(): Scan {
  return { files: 0, bytes: 0, skipped: 0, error: "", note: "", estimatedSaved: 0, sampled: 0 };
}

/** The log scrolls in a box of this height, so more files never reflow the page. */
const empty: Progress = {
  total: 0,
  processed: 0,
  failed: 0,
  done: 0,
  error: "",
  summary: "",
  log: [],
  failedLog: [],
  grown: 0,
  bytesBefore: 0,
  bytesAfter: 0,
  elapsedMs: 0,
};

function savedBytes(p: Progress): number {
  return Math.max(0, p.bytesBefore - p.bytesAfter);
}

function savingPercent(p: Progress): number {
  return p.bytesBefore > 0 ? Math.max(0, Math.round((savedBytes(p) / p.bytesBefore) * 100)) : 0;
}

function percent(p: Progress): number {
  return p.total > 0 ? Math.min(100, Math.round((p.processed / p.total) * 100)) : 0;
}

function initialSize() {
  const screen = displays().find((d) => d.primary) ?? displays()[0];
  const room = screen ? screen.visibleBounds.size : windowSize();
  return {
    width: Math.max(560, Math.min(1100, Math.round(room.width * 0.32))),
    height: Math.max(420, Math.min(900, Math.round(room.height * 0.6))),
  };
}

function number(text: string): number {
  const parsed = Number(text.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + " kB";
  return bytes + " B";
}

function shortPath(path: string): string {
  const name = path.split(/[\\/]/).pop() || path;
  const parent = path.slice(0, path.length - name.length).replace(/[\\/]$/, "");
  const dir = parent.split(/[\\/]/).pop() || "";
  return dir ? dir + "/" + name : name;
}

function App() {
  const c = colors();
  const settings = signal<Options>({ ...DEFAULTS });
  const running = signal(false);
  const stopping = signal(false);
  const stopped = signal(false);
  const counting = signal(false);
  const progress = signal<Progress>(empty);
  const started = signal(false);
  const scan = signal<Scan>(freshScan());
  const reportPath = signal("");
  const reportError = signal("");
  const advancedPanel = persistedFlag("webpify.advanced");

  function unstale() {
    unscheduleScan();
    scan.set(freshScan());
  }

  function set<K extends keyof Options>(key: K, value: Options[K]) {
    settings.update((s) => ({ ...s, [key]: value }));
    if (AFFECTS_SCAN.includes(key)) unstale();
  }

  function chooseQuality(quality: number) {
    settings.update((s) => ({ ...s, quality, lossless: false }));
    unstale();
  }

  function chooseFormat(format: string) {
    settings.update((s) => ({ ...s, format, lossless: format === "avif" ? false : s.lossless }));
    unstale();
  }

  async function chooseReplacement(mode: string) {
    if (mode === "delete" && settings().replaceInput !== "delete") {
      const answer = await AlertDialog.show({
        title: "Delete the originals?",
        description:
          "After each successful conversion the source file is deleted, not recycled. This cannot be undone.",
        actions: [
          { id: "cancel", label: "Keep originals", role: "cancel" },
          { id: "delete", label: "Delete them", role: "destructive" },
        ],
      });
      if (answer.action !== "delete") return;
    }
    set("replaceInput", mode);
  }

  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  let scanTicket = 0;

  function unscheduleScan() {
    if (scanTimer !== undefined) clearTimeout(scanTimer);
    scanTimer = undefined;
  }

  async function scanNow() {
    unscheduleScan();
    const asked = settings().input;
    if (!asked || running()) return;
    const ticket = ++scanTicket;
    counting.set(true);
    const answer = await Convert.scan(settings()).catch(() => null);
    if (ticket !== scanTicket) return;
    counting.set(false);
    if (answer && settings().input === asked) scan.set(answer);
  }

  function scheduleScan() {
    unscheduleScan();
    scanTimer = setTimeout(() => {
      scanTimer = undefined;
      void scanNow();
    }, 250);
  }

  async function pickFolder(which: "input" | "output") {
    const path = await Picker.folder().catch(() => "");
    if (!path) return;
    if (which === "input") dropTo(path);
    else set("output", path);
  }

  function dropTo(path: string) {
    set("input", path);
    void scanNow();
  }

  function typeInput(path: string) {
    set("input", path);
    scheduleScan();
  }

  let poller: ReturnType<typeof setInterval> | undefined;

  function stopPolling() {
    if (poller !== undefined) clearInterval(poller);
    poller = undefined;
  }

  async function start() {
    if (!settings().input || running()) return;
    const refused = await Convert.start(settings());
    if (refused) {
      progress.set({ ...empty, error: refused, done: 1 });
      return;
    }
    started.set(true);
    running.set(true);
    stopping.set(false);
    stopped.set(false);
    reportPath.set("");
    reportError.set("");
    progress.set(Convert.poll());
    poller = setInterval(() => {
      const next = Convert.poll();
      progress.set(next);
      if (next.done >= 1 || next.error) {
        running.set(false);
        stopping.set(false);
        stopPolling();
      }
    }, 150);
  }

  function stop() {
    Convert.cancel();
    stopping.set(true);
    stopped.set(true);
  }

  const done = () => progress().done >= 1 && !progress().error;

  effect(() => {
    const commands = keymap.bind(
      {
        "mod+enter": () => void (running() ? stop() : start()),
        "mod+o": () => void pickFolder("input"),
        "mod+shift+o": () => void pickFolder("output"),
        "mod+r": () => void scanNow(),
        escape: () => {
          if (running() && !stopping()) stop();
        },
      },
      { when: "always" },
    );
    const zooming = keymap.bind(
      {
        "mod+=": () => cycleZoom(),
        "mod+-": () => cycleZoomBack(),
      },
      { when: "notEditing" },
    );
    return () => {
      commands();
      zooming();
    };
  });

  return (
    <Window id="main" defaultSize={initialSize()}>
      <View
        testID="root"
        style={{ flex: 1, backgroundColor: c.canvas }}
        onFileDrop={(e) => {
          const folder = folderOf(e.uris.map(fromFileUrl));
          if (folder) dropTo(folder);
        }}
        onWheel={(e) => {
          if (e.modifiers.control) {
            wheelZoom(e.delta.y, e.deltaMode === "points");
          }
        }}
      >
        <Header progress={progress()}  />
        <Bar running={running()} finished={done()} stopped={stopped()} percent={percent(progress())} />

        <Scroll style={{ flex: 1 }}>
          <View style={{ padding: space[16], gap: space[12], paddingBottom: 0 }}>
            <FormField label="Source folder">
              <PathRow
                testID="input-folder"
                icon={glyph.folder}
                value={settings().input}
                placeholder="No folder chosen"
                shortcut={keymap.label("mod+o")}
                disabled={running()}
                onPick={typeInput}
                onBrowse={() => void pickFolder("input")}
                onSubmit={() => void scanNow()}
              />
            </FormField>

            <FormField label="Output folder">
              <PathRow
                testID="output-folder"
                icon={glyph.folderOpen}
                value={settings().output}
                placeholder={settings().input ? "webp_output" : "Next to the source"}
                shortcut={keymap.label("mod+shift+o")}
                disabled={running()}
                onPick={(path) => set("output", path)}
                onBrowse={() => void pickFolder("output")}
              />
            </FormField>

            <FormField label="Quality" hint={qualityHint(settings())}>
              <Segmented
                value={settings().lossless ? "lossless" : settings().quality}
                disabled={running()}
                isDisabled={(value) => value === "lossless" && settings().format === "avif"}
                onChange={(value: number | string) =>
                  value === "lossless" ? set("lossless", true) : chooseQuality(value as number)
                }
                segments={[
                  ...PRESETS.map((preset) => ({
                    value: preset as number | string,
                    label: String(preset),
                    testID: "quality-" + preset,
                  })),
                  { value: "lossless", label: "Lossless", testID: "quality-lossless" },
                ]}
              />
            </FormField>

            <View style={{ ...row, gap: space[8] }}>
              <Button
                testID="start"
                label={running() ? (stopping() ? "Stopping" : "Converting") : "Start"}
                icon={running() ? glyph.stop : glyph.play}
                tone="primary"
                disabled={!settings().input || running()}
                onPress={() => void start()}
                size={control.lg}
                tooltip={"Start  (" + keymap.label("mod+enter") + ")"}
                style={{ flex: 1 }}
              />
              <Button
                testID="stop"
                label="Stop"
                icon={glyph.x}
                size={control.lg}
                tooltip="Stop after the files already encoding  (Esc)"
                disabled={!running() || stopping()}
                onPress={stop}
              />
              <Button
                testID="recount"
                label="Count files"
                icon={glyph.list}
                size={control.lg}
                tooltip={"Count and estimate the saving  (" + keymap.label("mod+r") + ")"}
                disabled={!settings().input || running() || counting()}
                busy={counting()}
                onPress={() => void scanNow()}
              />
            </View>

            <Status
              counting={counting()}
              scan={scan()}
              hasInput={!!settings().input}
              running={running()}
            />

            <View style={{ ...row, gap: space[8], alignSelf: "flex-start" }}>
              <Button
                testID="advanced"
                label="Advanced"
                icon={advancedPanel.get() ? glyph.caretDown : glyph.caretRight}
                tone="ghost"
                expanded={advancedPanel.get()}
                onPress={() => {
                  foldNext();
                  advancedPanel.set(!advancedPanel.get());
                }}
              />
              <If when={changedSettings(settings()) > 0}>
                <Label variant="caption" tone="faint">
                  {changedSettings(settings()) + " changed"}
                </Label>
              </If>
            </View>
          </View>

          <If when={advancedPanel.get()}>
            <Settings
              settings={settings()}
              disabled={running()}
              set={(key, value) => set(key, value)}
              setFormat={chooseFormat}
              confirmReplacement={(mode) => void chooseReplacement(mode)}
            />
          </If>

          <View style={{ padding: space[16], gap: space[12] }}>
            <If when={progress().error}>
              <Banner text={progress().error} />
            </If>

            <If when={started() && (progress().total > 0 || progress().done >= 1)}>
              <Result
                progress={progress()}
                finished={done()}
                stopped={stopped()}
                onSave={(format) =>
                  void Convert.saveReport(settings().output || settings().input, format).then((result) => {
                    reportPath.set(result.startsWith("!") ? "" : result);
                    reportError.set(
                      result.startsWith("!") ? result.replace(/^!failed: |^!no run$/, "Couldn't save the report") : "",
                    );
                  })
                }
              />
            </If>

            <If when={reportPath()}>
              <View testID="report-saved" style={{ ...row, gap: space[8] }}>
                <Icon name={glyph.check} size={icon.sm} tone="green" />
                <Label variant="small" tone="green">
                  Report saved
                </Label>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Label testID="report-path" variant="caption" tone="faint" mono lines={1}>
                    {reportPath()}
                  </Label>
                </View>
              </View>
            </If>

            <If when={reportError()}>
              <Banner text={reportError()} />
            </If>

            <If when={started() && progress().log.length > 0}>
              <LogPanel log={progress().log} />
            </If>
          </View>
        </Scroll>
      </View>
    </Window>
  );
}

function Status(props: { counting: boolean; scan: Scan; hasInput: boolean; running: boolean }) {
  const answered = () => props.scan.files > 0 || !!props.scan.note;
  const quiet = () => !props.counting && !props.scan.error && !answered();
  return (
    <View style={{ minHeight: space[16] }}>
      <If when={!props.running}>
        <View testID="scan-counting" style={{ ...row, gap: space[8] }}>
          <If when={props.counting}>
            <Label variant="small" tone="muted">
              Counting files and measuring a sample...
            </Label>
          </If>
        </View>

        <View testID="scan-error" style={{ ...row, gap: space[8] }}>
          <If when={!props.counting && !!props.scan.error}>
            <Icon name={glyph.warning} size={icon.sm} tone="red" />
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Label variant="small" tone="red">
                {props.scan.error}
              </Label>
            </View>
          </If>
        </View>

        <View testID="scan-result" style={{ ...row, gap: space[8], flexWrap: "wrap" }}>
          <If when={!props.counting && !props.scan.error && answered()}>
            <If when={props.scan.files > 0}>
              <Label variant="small" tone="mutedInk">
                {`${props.scan.files} files \u00b7 ${formatBytes(props.scan.bytes)}` +
                  (props.scan.estimatedSaved > 0
                    ? ` \u2248 save ${formatBytes(props.scan.estimatedSaved)} from ${props.scan.sampled} sampled`
                    : "")}
              </Label>
            </If>
            <If when={props.scan.files > 0 && props.scan.skipped > 0}>
              <Label variant="small" tone="faint">
                {`\u00b7 ${props.scan.skipped} skipped`}
              </Label>
            </If>
            <If when={!!props.scan.note}>
              <Label variant="small" tone="faint">
                {props.scan.note}
              </Label>
            </If>
          </If>
        </View>

        <View testID="scan-empty" style={{ ...row, gap: space[8] }}>
          <If when={quiet() && !props.hasInput}>
            <Label variant="small" tone="faint">
              Converts a folder of images to WebP, keeping only the results that are smaller.
            </Label>
          </If>
        </View>
      </If>
    </View>
  );
}

function Header(props: { progress: Progress }) {
  const c = colors();
  return (
    <View
      desktop={{ windowDrag: true }}
      style={{
        ...row,
        height: (control.lg + space[8]) * zoom(),
        paddingHorizontal: space[16],
        gap: space[8],
        backgroundColor: c.surface,
        borderBottomWidth: 1,
        borderColor: c.border,
        flexShrink: 0,
      }}
    >
      <Icon name={glyph.image} size={icon.md} />
      <Label variant="subtitle" weight={weight.strong}>
        Webpify
      </Label>
      <View style={{ flex: 1 }} />
      <If when={props.progress.total > 0}>
        <Label variant="caption" tone="muted">
          {props.progress.processed + "/" + props.progress.total}
        </Label>
      </If>
      <View style={{ ...row, gap: space[4], marginLeft: space[8], flexShrink: 0 }}>
        <Button
          testID="zoom-out"
          icon={glyph.minus}
          iconOnly
          tone="ghost"
          accessibilityLabel="Smaller"
          tooltip="Smaller  (Ctrl -)"
          disabled={zoom() <= STEPS_MIN}
          onPress={() => cycleZoomBack()}
        />
        <Label testID="zoom-level" variant="caption" tone="muted" mono lines={1}>
          {zoomLabel()}
        </Label>
        <Button
          testID="zoom-in"
          icon={glyph.plus}
          iconOnly
          tone="ghost"
          accessibilityLabel="Larger"
          tooltip="Larger  (Ctrl +)"
          disabled={zoom() >= STEPS_MAX}
          onPress={() => cycleZoom()}
        />
      </View>
    </View>
  );
}

function Bar(props: { running: boolean; finished: boolean; stopped: boolean; percent: number }) {
  const c = colors();
  const fill = () => (props.stopped ? c.warning : c.green);
  return (
    <View style={{ height: space[2], backgroundColor: props.running ? c.border : "transparent", flexShrink: 0 }}>
      <If when={props.running}>
        <View style={{ height: space[2], width: (props.percent + "%") as any, backgroundColor: c.ink }} />
      </If>
      <If when={!props.running && (props.finished || props.stopped)}>
        <View
          style={{
            height: space[2],
            width: ((props.stopped ? props.percent : 100) + "%") as any,
            backgroundColor: fill(),
          }}
        />
      </If>
    </View>
  );
}

function PathRow(props: {
  testID?: string;
  icon: string;
  value: string;
  placeholder?: string;
  shortcut?: string;
  disabled?: boolean;
  onPick: (path: string) => void;
  onBrowse: () => void;
  onSubmit?: () => void;
}) {
  return (
    <View style={{ ...row, gap: space[8] }}>
      <View style={{ flexGrow: 1, flexShrink: 1 }}>
        <Field
          testID={props.testID}
          label={props.placeholder ?? "folder"}
          value={props.value}
          placeholder={props.placeholder}
          compact
          readonly={props.disabled}
          onChange={(value) => props.onPick(value)}
          onSubmit={props.onSubmit}
        />
      </View>
      <Button
        label="Browse"
        icon={props.icon}
        disabled={props.disabled}
        tooltip={props.shortcut ? "Browse  (" + props.shortcut + ")" : undefined}
        onPress={props.onBrowse}
      />
    </View>
  );
}

function Banner(props: { text: string }) {
  const c = colors();
  return (
    <View
      style={{
        ...row,
        gap: space[8],
        paddingHorizontal: space[8],
        paddingVertical: space[8],
        borderWidth: 1,
        borderColor: c.red,
        backgroundColor: c.redFill,
      }}
    >
      <Icon name={glyph.warning} size={icon.sm} tone="red" />
      <Label variant="small" tone="red">
        {props.text}
      </Label>
    </View>
  );
}

function Result(props: {
  progress: Progress;
  finished: boolean;
  stopped: boolean;
  onSave: (format: string) => void;
}) {
  const wrote = () => props.progress.bytesAfter > 0;
  const tone = () => (!props.finished ? "ink" : wrote() ? "green" : "warningInk");
  const caption = () => (!props.finished ? "progress" : wrote() ? "smaller" : "nothing written");
  return (
    <Card padding={space[16]} gap={space[8]} surface="surface">
      <View style={{ ...row, gap: space[8] }}>
        <Label variant="display" weight={weight.strong} tone={tone()}>
          {(props.finished ? savingPercent(props.progress) : percent(props.progress)) + "%"}
        </Label>
        <View style={{ paddingBottom: space[4], gap: space[2] }}>
          <Label variant="caption" tone="muted">
            {caption()}
          </Label>
          <Label variant="small" tone="mutedInk">
            {props.stopped
              ? `Stopped after ${props.progress.processed} of ${props.progress.total}`
              : props.progress.processed + " of " + props.progress.total + " converted"}
          </Label>
          <If when={props.progress.bytesBefore > 0}>
            <Label variant="small" tone="mutedInk" mono>
              {formatBytes(props.progress.bytesBefore) +
                " \u2192 " +
                formatBytes(props.progress.bytesAfter) +
                "  saved " +
                formatBytes(savedBytes(props.progress))}
            </Label>
          </If>
          <If when={props.progress.elapsedMs > 0}>
            <Label variant="caption" tone="faint" mono>
              {"in " + (props.progress.elapsedMs / 1000).toFixed(1) + " s"}
            </Label>
          </If>
          <If when={props.finished && !wrote()}>
            <Label variant="small" tone="warningInk">
              Every file would have grown, so none was written.
            </Label>
          </If>
          <If when={props.progress.grown > 0}>
            <Label variant="small" tone="warningInk">
              {`${props.progress.grown} skipped: converting them would make them bigger`}
            </Label>
          </If>
          <If when={props.progress.failed > 0}>
            <Label variant="small" tone="red">
              {`${props.progress.failed} failed`}
            </Label>
          </If>
        </View>
      </View>
      <If when={props.finished}>
        <Separator />
        <View style={{ ...row, gap: space[8] }}>
          <Caption text="Save report" />
          <View style={{ flex: 1 }} />
          <Chip label="JSON" onPress={() => props.onSave("json")} />
          <Chip label="CSV" onPress={() => props.onSave("csv")} />
          <Chip label="HTML" onPress={() => props.onSave("html")} />
        </View>
      </If>
    </Card>
  );
}

function LogPanel(props: { log: LogEntry[] }) {
  const c = colors();
  const savedCount = () => props.log.filter((e) => !e.failed && e.saved > 0).length;
  return (
    <View testID="log-panel" style={{ gap: space[4] }}>
      <View style={{ ...row, gap: space[8], height: space[24] }}>
        <Caption text="Files" />
        <Label variant="caption" tone="faint">
          {`${props.log.length} · ${savedCount()} smaller`}
        </Label>
        <View style={{ flex: 1 }} />
        <Caption text="Saved" />
      </View>
      <View
        style={{
          height: log.height,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.canvas,
          overflow: "hidden",
        }}
      >
        <List
          each={props.log}
          keyExtractor={(entry, index) => entry.path + index}
          maintainVisibleContentPosition={{ autoscrollToBottomThreshold: space[24] }}
          style={{ flex: 1 }}
        >
          {(entry) => <LogRow entry={entry()} />}
        </List>
      </View>
    </View>
  );
}

function LogRow(props: { entry: LogEntry }) {
  const c = colors();
  const reason = () => {
    // "Failed to convert /a/b.jpg: Failed to read image: /a/b.jpg: Format
    // error decoding Jpeg: ..." - the path repeats and the message may carry
    // newlines, so take the clause that says what actually went wrong.
    const flat = props.entry.error.split("\n").join(" ").trim();
    const clauses = flat.split(": ").map((part) => part.trim()).filter(Boolean);
    const text = clauses.find((part) => /error|decod|format|unsupport/i.test(part)) ?? clauses.slice(-1)[0] ?? flat;
    return text.length > 70 ? text.slice(0, 70) + "\u2026" : text;
  };
  return (
    <View
      style={{
        ...row,
        gap: space[8],
        height: space[20],
        paddingHorizontal: space[8],
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      <View style={{ flexShrink: 1, minWidth: 0, maxWidth: "55%" }}>
        <Label variant="caption" tone={props.entry.failed ? "red" : "mutedInk"} mono lines={1}>
          {shortPath(props.entry.path)}
        </Label>
      </View>
      <If when={props.entry.failed && !!props.entry.error}>
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
          <Label variant="caption" tone="faint" lines={1}>
            {reason()}
          </Label>
        </View>
      </If>
      <If when={!props.entry.failed}>
        <View style={{ flex: 1 }} />
      </If>
      <Label
        variant="caption"
        mono
        tone={props.entry.failed ? "red" : props.entry.saved > 0 ? "green" : props.entry.saved < 0 ? "warningInk" : "faint"}
      >
        {props.entry.failed ? "failed" : `${props.entry.saved > 0 ? "+" : ""}${props.entry.saved}%`}
      </Label>
    </View>
  );
}

function Settings(props: {
  settings: Options;
  disabled?: boolean;
  set: <K extends keyof Options>(key: K, value: Options[K]) => void;
  setFormat: (format: string) => void;
  confirmReplacement: (mode: string) => void;
}) {
  const s = () => props.settings;
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors().border }}>
      <SectionHeader title="Output" />
      <ListRow
        title="Format"
        trailing={
          <View style={{ ...row, gap: space[8] }}>
            <Chip
              label="WebP"
              selected={s().format === "webp"}
              disabled={props.disabled}
              onPress={() => props.setFormat("webp")}
            />
            <Chip
              label="AVIF"
              selected={s().format === "avif"}
              disabled={props.disabled}
              onPress={() => props.setFormat("avif")}
            />
          </View>
        }
      >
        {}
      </ListRow>
      <ListRow
        title="Overwrite existing"
        detail="Replace a file that is already there"
        trailing={
          <ToggleSwitch
            testID="overwrite"
            label="Overwrite existing"
            compact
            checked={s().overwrite}
            disabled={props.disabled}
            onChange={(v) => props.set("overwrite", v)}
          />
        }
      />
      <ListRow
        title="Keep folder structure"
        detail="Mirror the source tree in the output folder"
        trailing={
          <ToggleSwitch
            testID="preserve-structure"
            label="Keep folder structure"
            compact
            checked={s().preserveStructure}
            disabled={props.disabled}
            onChange={(v) => props.set("preserveStructure", v)}
          />
        }
      />
      <ListRow
        title="Re-encode WebP sources"
        detail="Convert files that are already WebP"
        trailing={
          <ToggleSwitch
            testID="reencode-webp"
            label="Re-encode WebP sources"
            compact
            checked={s().reencodeWebp}
            disabled={props.disabled}
            onChange={(v) => props.set("reencodeWebp", v)}
          />
        }
      />

      <SectionHeader title="Which files" />
      <ListRow
        title="Extensions"
        detail="Only these, comma separated"
        trailing={
          <View style={{ width: field.wide }}>
            <Field
              testID="formats"
              label="Extensions"
              value={s().formats}
              placeholder="jpg, png"
              compact
              readonly={props.disabled}
              onChange={(v) => props.set("formats", v)}
            />
          </View>
        }
      />
      <ListRow
        title="Skip under"
        detail="In kilobytes"
        trailing={
          <View style={{ width: field.narrow }}>
            <Field
              testID="min-size"
              label="Skip under KB"
              value={String(s().minSize)}
              compact
              readonly={props.disabled}
              onChange={(v) => props.set("minSize", number(v))}
            />
          </View>
        }
      />
      <ListRow
        title="Skip over"
        detail="In megabytes"
        trailing={
          <View style={{ width: field.narrow }}>
            <Field
              testID="max-size"
              label="Skip over MB"
              value={String(s().maxSize)}
              compact
              readonly={props.disabled}
              onChange={(v) => props.set("maxSize", number(v))}
            />
          </View>
        }
      />

      <SectionHeader title="Running" />
      <ListRow
        title="Threads"
        detail="0 uses every core"
        trailing={
          <View style={{ width: field.narrow }}>
            <Field
              testID="threads"
              label="Threads"
              value={String(s().threads)}
              compact
              readonly={props.disabled}
              onChange={(v) => props.set("threads", number(v))}
            />
          </View>
        }
      />
      <ListRow
        title="After a conversion"
        detail={s().replaceInput === "off" ? "Keep the source file" : "Source files are removed after a successful conversion"}
        detailLines={1}
        trailing={
          <View style={{ ...row, gap: space[8] }}>
            <Chip
              label="Keep"
              selected={s().replaceInput === "off"}
              disabled={props.disabled}
              onPress={() => props.confirmReplacement("off")}
            />
            <Chip
              label="Recycle"
              selected={s().replaceInput === "recycle"}
              disabled={props.disabled}
              onPress={() => props.confirmReplacement("recycle")}
            />
            <Chip
              testID="replace-delete"
              label="Delete"
              selected={s().replaceInput === "delete"}
              disabled={props.disabled}
              onPress={() => props.confirmReplacement("delete")}
            />
          </View>
        }
      />
    </View>
  );
}

void loadZoom();

mount(App);
