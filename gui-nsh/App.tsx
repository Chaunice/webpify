import { computed, effect, keymap, List, mount, reduceMotion, signal, Scroll, Text, token, View, windowSize } from "nsh";
import { Window, displays } from "nsh/desktop";
import { AlertDialog, Sheet } from "nsh/base";
import {
  Alert,
  Badge,
  Button,
  Caption,
  DescriptionList,
  Divider,
  FieldSet,
  Heading,
  IconButton,
  ProgressBar,
  SearchField,
  SegmentedControl,
  Switch,
  Text as MutedText,
  TextField,
  ToggleButton,
} from "ely/ui";
import { Convert, Picker, Options, Progress, Scan, LogEntry } from "webpify-native";
import { persistedFlag } from "./ui/persist";
import { folderOf, fromFileUrl } from "./ui/paths";

const PRESETS = [65, 80, 90];
const QUALITY_ITEMS = [...PRESETS.map((preset) => String(preset)), "Lossless"];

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

function freshScan(): Scan {
  return { files: 0, bytes: 0, skipped: 0, error: "", note: "", estimatedSaved: 0, sampled: 0 };
}

const empty: Progress = {
  total: 0,
  processed: 0,
  failed: 0,
  done: 0,
  error: "",
  summary: "",
  log: [],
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
    height: Math.max(420, Math.min(900, Math.round(room.height * 0.62))),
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
  const advanced = persistedFlag("webpify.advanced");
  const folded = () => advanced.get();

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

  function chooseQualityItem(index: number) {
    if (index < PRESETS.length) chooseQuality(PRESETS[index]);
    else if (settings().format !== "avif") set("lossless", true);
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
    const answer = await Convert.scan(settings()).catch((e) => {
      scan.set({ ...freshScan(), error: "scan failed: " + String(e) });
      return null;
    });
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
    return () => commands();
  });

  const chosenQuality = () =>
    settings().lossless ? PRESETS.length : Math.max(0, PRESETS.indexOf(settings().quality));

  return (
    <Window id="main" defaultSize={initialSize()}>
      <View
        testID="root"
        class="flex-1 bg-background"
        onFileDrop={(e) => {
          const folder = folderOf(e.uris.map(fromFileUrl));
          if (folder) dropTo(folder);
        }}
      >
        <View
          desktop={{ windowDrag: true }}
          class="flex-row items-center gap-3 px-4 bg-card"
          style={{
            height: 44,
            borderBottomWidth: 1,
            borderColor: token("border"),
            flexShrink: 0,
          }}
        >
          <Heading text="Webpify" />
          <Badge label={statusWord(running(), stopping(), done(), started())} size="large" variant={statusLook(running(), started())} />
          <View class="flex-1" />
          <Button
            testID="recount"
            label="Count files"
            size="small"
            variant="outline"
            disabled={!settings().input || running() || counting()}
            onPress={() => void scanNow()}
          />
          <Button
            testID="advanced"
            label="Advanced"
            size="small"
            variant={folded() ? "primary" : "quiet"}
            disabled={running()}
            onPress={() => advanced.set(!folded())}
          />
        </View>

        <Scroll class="flex-1">
          <View class="gap-4 px-4 py-3">
            <View class="gap-1">
              <View class="flex-row items-end gap-2">
                <View class="flex-1">
                  <TextField
                    testID="input-folder"
                    label="Source folder"
                    value={settings().input}
                    placeholder="No folder chosen"
                    disabled={running()}
                    onChange={({ value }) => typeInput(value)}
                    onSubmit={() => void scanNow()}
                  />
                </View>
                <IconButton
                  glyph="folder"
                  label="Pick the source folder"
                  variant="outline"
                  size="small"
                  disabled={running()}
                  onPress={() => void pickFolder("input")}
                />
              </View>
              <MutedText variant="muted" text={keymap.label("mod+o") + " picks one"} />
            </View>

            <View class="flex-row items-end gap-2">
              <View class="flex-1">
                <TextField
                  testID="output-folder"
                  label="Output folder"
                  value={settings().output}
                  placeholder={settings().input ? "webp_output" : "Next to the source"}
                  disabled={running()}
                  onChange={({ value }) => set("output", value)}
                />
              </View>
              <IconButton
                glyph="folder"
                label="Pick the output folder"
                variant="outline"
                size="small"
                disabled={running()}
                onPress={() => void pickFolder("output")}
              />
            </View>

            <View class="flex-row items-start gap-3">
              <View class="flex-1 gap-1">
                <SegmentedControl
                  testID="quality"
                  label="Quality"
                  items={QUALITY_ITEMS}
                  value={chosenQuality()}
                  disabled={running()}
                  size="small"
                  onChange={({ index }) => chooseQualityItem(index)}
                />
                <MutedText variant="muted" text={qualityHint(settings())} />
              </View>
              <View class="w-32">
                <SegmentedControl
                  testID="format"
                  label="Format"
                  items={["WebP", "AVIF"]}
                  value={settings().format === "avif" ? 1 : 0}
                  disabled={running()}
                  size="small"
                  onChange={({ index }) => chooseFormat(index === 1 ? "avif" : "webp")}
                />
              </View>
            </View>

            <View class="flex-row items-center gap-2">
              <Button
                testID="start"
                label={running() ? (stopping() ? "Stopping" : "Converting") : "Start"}
                variant="primary"
                size="large"
                disabled={!settings().input || running()}
                onPress={() => void start()}
                style={{ flex: 1 }}
              />
              <Button
                testID="stop"
                label="Stop"
                variant="quiet"
                size="large"
                disabled={!running() || stopping()}
                onPress={stop}
              />
            </View>

            <Status
              counting={counting()}
              scan={scan()}
              hasInput={!!settings().input}
              running={running()}
            />

            {progress().error && !running() ? (
              <Alert title="The run stopped" body={progress().error} variant="danger" />
            ) : null}

            <Ran
              progress={progress()}
              started={started()}
              finished={done()}
              stopped={stopped()}
              reportPath={reportPath()}
              reportError={reportError()}
              onSave={(format) =>
                void Convert.saveReport(settings().output || settings().input, format).then((result) => {
                  reportPath.set(result.startsWith("!") ? "" : result);
                  reportError.set(
                    result.startsWith("!") ? result.replace(/^!failed: |^!no run$/, "Couldn't save the report") : "",
                  );
                })
              }
            />
          </View>
        </Scroll>

        <Sheet
          open={folded()}
          side="right"
          accessibilityLabel="Advanced"
          onOpenChange={({ open }) => {
            if (!open) advanced.set(false);
          }}
          popupStyle={{
            width: "100%",
            maxWidth: 384,
            height: "100%",
            backgroundColor: token("card"),
            borderLeftWidth: 2,
            borderLeftColor: token("foreground"),
          }}
          backdropStyle={{ backgroundColor: token("foreground").slice(0, 7) + "66" }}
        >
          <View style={{ flexDirection: "column", width: "100%", height: "100%" }}>
            <View
              class="flex-row items-center gap-3 pl-4 pr-2"
              style={{
                minHeight: 40,
                flexShrink: 0,
                borderBottomWidth: 2,
                borderColor: token("foreground"),
              }}
            >
              <View style={{ width: 2, height: 16, backgroundColor: token("accent") }} />
              <Text
                style={{
                  flex: 1,
                  fontFamily: token("font-mono"),
                  fontWeight: 500,
                  fontSize: 18,
                  lineHeight: 24,
                  color: token("card-foreground"),
                }}
              >
                ADVANCED
              </Text>
              <IconButton glyph="close" label="Close" variant="quiet" onPress={() => advanced.set(false)} />
            </View>
            <Scroll testID="advanced-scroll" class="flex-1">
              <View class="gap-4 p-4">
                <Settings
                  settings={settings()}
                  disabled={running()}
                  set={(key, value) => set(key, value)}
                  setFormat={chooseFormat}
                  confirmReplacement={(mode) => void chooseReplacement(mode)}
                />
              </View>
            </Scroll>
          </View>
        </Sheet>
      </View>
    </Window>
  );
}

function statusWord(running: boolean, stopping: boolean, done: boolean, started: boolean): string {
  if (running) return stopping ? "Stopping" : "Converting";
  if (done) return "Done";
  return started ? "Stopped" : "Ready";
}

function statusLook(running: boolean, started: boolean): "ink" | "accent" | "outline" | "live" {
  if (running) return "accent";
  return started ? "ink" : "outline";
}

function Status(props: { counting: boolean; scan: Scan; hasInput: boolean; running: boolean }) {
  return (
    <View class="gap-1">
      <If when={!props.running && !!props.scan.error}>
        <Alert title="Couldn't count the files" body={`${props.scan.error}`} variant="danger" />
      </If>
      <If when={!props.running && !props.scan.error && props.counting}>
        <Caption text="Counting files and measuring a sample…" />
      </If>
      <If
        when={
          !props.running && !props.scan.error && !props.counting && (props.scan.files > 0 || !!props.scan.note)
        }
      >
        <Caption text={scanLine(props.scan)} />
      </If>
      <If
        when={
          !props.running &&
          !props.scan.error &&
          !props.counting &&
          props.scan.files === 0 &&
          !props.scan.note &&
          !props.hasInput
        }
      >
        <Caption text="Converts a folder of images to WebP, keeping only the results that are smaller." />
      </If>
    </View>
  );
}

function scanLine(scan: Scan): string {
  const parts = [`${scan.files} files · ${formatBytes(scan.bytes)}`];
  if (scan.estimatedSaved > 0)
    parts.push(`≈ save ${formatBytes(scan.estimatedSaved)} from ${scan.sampled} sampled`);
  if (scan.skipped > 0) parts.push(`${scan.skipped} excluded`);
  if (scan.note) parts.push(scan.note);
  return parts.join(" · ");
}

function Ran(props: {
  progress: Progress;
  started: boolean;
  finished: boolean;
  stopped: boolean;
  reportPath: string;
  reportError: string;
  onSave: (format: string) => void;
}) {
  return (
    <If when={props.started}>
      <View class="gap-3">
        <ProgressBar
          label={props.finished ? "Finished" : props.stopped ? "Stopped" : "Encoding"}
          value={props.finished ? 100 : percent(props.progress)}
          format="{value}%"
          size="small"
        />
        <DescriptionList terms={numbers(props).terms} details={numbers(props).details} />
        <If when={props.finished}>
          <View class="flex-row items-center gap-2">
            <MutedText variant="muted" text="Save a report" />
            <View class="flex-1" />
            <Button testID="save-json" label="JSON" size="small" variant="outline" onPress={() => props.onSave("json")} />
            <Button testID="save-csv" label="CSV" size="small" variant="outline" onPress={() => props.onSave("csv")} />
            <Button testID="save-html" label="HTML" size="small" variant="outline" onPress={() => props.onSave("html")} />
          </View>
        </If>
        <If when={!!props.reportPath}>
          <MutedText variant="muted" text={`Report saved to ${props.reportPath}`} />
        </If>
        <If when={!!props.reportError}>
          <Alert title="Couldn't save the report" body={`${props.reportError}`} variant="warning" />
        </If>
        <If when={props.progress.log.length > 0}>
          <Files log={props.progress.log} />
        </If>
      </View>
    </If>
  );
}

function numbers(props: { progress: Progress; finished: boolean; stopped: boolean }): {
  terms: string[];
  details: string[];
} {
  const terms: string[] = [];
  const details: string[] = [];
  const push = (term: string, detail: string) => {
    terms.push(term);
    details.push(detail);
  };
  const wrote = props.progress.bytesAfter > 0;
  push(
    props.finished ? (wrote ? "Saved" : "Nothing written") : props.stopped ? "Stopped" : "Progress",
    (props.finished ? savingPercent(props.progress) : percent(props.progress)) + "%",
  );
  push("Converted", `${props.progress.processed} of ${props.progress.total}`);
  if (props.progress.bytesBefore > 0)
    push("Size", `${formatBytes(props.progress.bytesBefore)} → ${formatBytes(props.progress.bytesAfter)}`);
  if (props.progress.elapsedMs > 0) push("Took", (props.progress.elapsedMs / 1000).toFixed(1) + " s");
  if (props.progress.failed > 0) push("Failed", String(props.progress.failed));
  if (props.progress.grown > 0) push("Left alone", `${props.progress.grown} would grow`);
  return { terms, details };
}

function Files(props: { log: LogEntry[] }) {
  const query = signal("");
  const level = signal(0);
  const following = signal(true);
  let rows: { scrollToEnd(options?: { animated?: boolean }): void } | null = null;
  const shown = computed(() => {
    const needle = query().toLowerCase();
    const want = level() === 1 ? "INFO" : level() === 2 ? "ERROR" : "";
    return props.log
      .map((entry, index) => {
        const tag = entry.failed ? "ERROR" : "INFO";
        const message = messageOf(entry);
        return { key: String(index), tag, line: `${tag}: ${message}`, message };
      })
      .filter((row) => (!want || row.tag === want) && (!needle || row.line.toLowerCase().includes(needle)));
  });
  effect(() => {
    if (following() && shown().length > 0) rows?.scrollToEnd({ animated: !reduceMotion() });
  });
  return (
    <View testID="log-panel" style={{ backgroundColor: token("card") }}>
      <View
        class="flex-row items-end gap-2 p-2"
        style={{ borderBottomWidth: 1, borderColor: token("foreground") }}
      >
        <View class="flex-1" style={{ minWidth: 160 }}>
          <SearchField
            testID="log-filter"
            label="Filter"
            placeholder="Filter"
            clear="Clear filter"
            value={query()}
            onChange={({ value }) => query.set(value)}
          />
        </View>
        <SegmentedControl
          testID="log-levels"
          label="Files"
          items={["All", "Info", "Error"]}
          value={level()}
          size="small"
          onChange={({ index }) => level.set(index)}
        />
        <ToggleButton
          testID="log-follow"
          label={following() ? "Follow" : "Paused"}
          pressed={following()}
          size="small"
          onChange={({ value }) => following.set(value)}
        />
      </View>
      <List
        testID="log-lines"
        each={shown()}
        keyExtractor={(line) => line.key}
        estimatedItemSize={24}
        style={{ height: 256, width: "100%" }}
        ref={(node) => {
          rows = node;
        }}
        empty={
          <View class="p-2">
            <MutedText variant="muted" text="No lines match" />
          </View>
        }
      >
        {(line) => (
          <View
            accessible
            accessibilityLabel={line().line}
            class="flex-row items-start gap-2 px-2"
            style={{
              minHeight: 24,
              borderLeftWidth: 2,
              borderColor: line().tag === "ERROR" ? token("destructive") : "transparent",
            }}
          >
            <Text
              style={{
                fontFamily: token("font-dot"),
                fontWeight: 900,
                fontSize: 8,
                lineHeight: 12,
                minWidth: 48,
                flexShrink: 0,
                color: token("foreground"),
              }}
            >
              {line().tag}
            </Text>
            <Text
              style={{
                fontFamily: token("font-mono"),
                fontSize: 12,
                lineHeight: 16,
                flex: 1,
                minWidth: 0,
                color: token("foreground"),
              }}
            >
              {line().message}
            </Text>
          </View>
        )}
      </List>
    </View>
  );
}

function messageOf(entry: LogEntry): string {
  const where = shortPath(entry.path);
  if (entry.failed) return `${where} — ${reason(entry)}`;
  const size = entry.saved > 0 ? `+${entry.saved}%` : entry.saved < 0 ? `${entry.saved}%` : "same size";
  return `${where} — ${size} (${formatBytes(entry.before)} → ${formatBytes(entry.after)})`;
}

function reason(entry: LogEntry): string {
  const flat = entry.error.split("\n").join(" ").trim();
  const clauses = flat.split(": ").map((part) => part.trim()).filter(Boolean);
  const text = clauses.find((part) => /error|decod|format|unsupport/i.test(part)) ?? clauses.slice(-1)[0] ?? flat;
  return text.length > 70 ? text.slice(0, 70) + "…" : text;
}

function Settings(props: {
  settings: Options;
  disabled?: boolean;
  set: <K extends keyof Options>(key: K, value: Options[K]) => void;
  setFormat: (format: string) => void;
  confirmReplacement: (mode: string) => void;
}) {
  const s = () => props.settings;
  const replacement = ["off", "recycle", "delete"];
  return (
    <View class="gap-4">
      <FieldSet legend="Output">
        <SegmentedControl
          label="Format"
          items={["WebP", "AVIF"]}
          value={s().format === "avif" ? 1 : 0}
          disabled={props.disabled}
          size="small"
          onChange={({ index }) => props.setFormat(index === 1 ? "avif" : "webp")}
        />
        <Switch
          testID="overwrite"
          label="Overwrite existing"
          hint="Replace a file that is already there."
          checked={s().overwrite}
          disabled={props.disabled}
          onChange={({ value }) => props.set("overwrite", value)}
        />
        <Switch
          testID="preserve-structure"
          label="Keep folder structure"
          hint="Mirror the source tree in the output folder."
          checked={s().preserveStructure}
          disabled={props.disabled}
          onChange={({ value }) => props.set("preserveStructure", value)}
        />
        <Switch
          testID="reencode-webp"
          label="Re-encode WebP sources"
          hint="Convert files that are already WebP."
          checked={s().reencodeWebp}
          disabled={props.disabled}
          onChange={({ value }) => props.set("reencodeWebp", value)}
        />
      </FieldSet>

      <FieldSet legend="Which files">
        <TextField
          testID="formats"
          label="Extensions"
          placeholder="jpg, png"
          hint="Only these, comma separated."
          value={s().formats}
          disabled={props.disabled}
          onChange={({ value }) => props.set("formats", value)}
        />
        <View class="flex-row gap-3">
          <View class="flex-1">
            <TextField
              testID="min-size"
              label="Skip under"
              hint="In kilobytes."
              value={String(s().minSize)}
              disabled={props.disabled}
              onChange={({ value }) => props.set("minSize", number(value))}
            />
          </View>
          <View class="flex-1">
            <TextField
              testID="max-size"
              label="Skip over"
              hint="In megabytes."
              value={String(s().maxSize)}
              disabled={props.disabled}
              onChange={({ value }) => props.set("maxSize", number(value))}
            />
          </View>
        </View>
      </FieldSet>

      <FieldSet legend="Running" note="Peak memory is threads × pixels; 0 uses every core.">
        <TextField
          testID="threads"
          label="Threads"
          value={String(s().threads)}
          disabled={props.disabled}
          onChange={({ value }) => props.set("threads", number(value))}
        />
        <SegmentedControl
          testID="replace-input"
          label="After a conversion"
          items={["Keep", "Recycle", "Delete"]}
          value={Math.max(0, replacement.indexOf(s().replaceInput))}
          disabled={props.disabled}
          size="small"
          onChange={({ index }) => props.confirmReplacement(replacement[index])}
        />
      </FieldSet>

      <Divider />
      <Caption
        text={
          s().replaceInput === "off"
            ? "Source files stay where they are."
            : "Source files are removed once they converted."
        }
      />
    </View>
  );
}

mount(App);
