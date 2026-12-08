import { mount, signal, Text, View, Scroll, platform } from "nsh";
import { Input } from "nsh/base";
import { Button } from "./ui/button";
import { Window } from "nsh/desktop";
import { Icon } from "nsh-icon";
import { Chip } from "./ui/chip";
import { Toggle } from "./ui/toggle";
import { Field, Group } from "./ui/field";
import {
  Bolt,
  Check,
  ChevronDown,
  ChevronRight,
  FileAnalytics,
  Folder,
  FolderOpen,
  Photo,
  PlayerPlay,
  Trash,
  X,
} from "nsh-icon-tabler";
import { Convert, Picker, Options, Progress, Scan } from "webpify-native";


const mono = platform.os === "windows" ? "Cascadia Mono" : "monospace";

const PRESETS = [
  { quality: 65, label: "Smaller" },
  { quality: 80, label: "Balanced" },
  { quality: 90, label: "Sharper" },
];

const empty: Progress = {
  total: 0,
  processed: 0,
  failed: 0,
  done: 0,
  error: "",
  summary: "",
  log: [],
};

function percent(p: Progress): number {
  return p.total > 0 ? Math.min(100, Math.round((p.processed / p.total) * 100)) : 0;
}

function App() {
  const settings = signal<Options>({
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
  });
  const running = signal(false);
  const progress = signal<Progress>(empty);
  const started = signal(false);
  const scan = signal<Scan>({ files: 0, bytes: 0, skipped: 0, error: "" });
  const reportPath = signal("");
  const advanced = signal(false);

  function set<K extends keyof Options>(key: K, value: Options[K]) {
    settings.update((s) => ({ ...s, [key]: value }));
    scan.set({ files: 0, bytes: 0, skipped: 0, error: "" });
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
    reportPath.set("");
    progress.set(Convert.poll());
    poller = setInterval(() => {
      const next = Convert.poll();
      progress.set(next);
      if (next.done >= 1 || next.error) {
        running.set(false);
        stopPolling();
      }
    }, 150);
  }

  async function preview() {
    scan.set(await Convert.scan(settings()));
  }

  const done = () => progress().done >= 1 && !progress().error;

  return (
    <Window id="main">
      <View class="flex-1 bg-background">
        <TitleBar progress={progress()} scan={scan()} />
        <ProgressStrip running={running()} finished={done()} percent={percent(progress())} />

        <Scroll class="flex-1">
          <View class="gap-3 p-4">
            <PathField
              testID="input-folder"
              icon={Folder}
              value={settings().input}
              placeholder="choose a folder of images"
              disabled={running()}
              onPick={(path) => set("input", path)}
            />
            <PathField
              testID="output-folder"
              icon={FolderOpen}
              value={settings().output}
              placeholder={settings().input ? "webp_output" : "next to the source"}
              disabled={running()}
              onPick={(path) => set("output", path)}
            />

            <QualityRow
              quality={settings().quality}
              lossless={settings().lossless}
              disabled={running()}
              onQuality={(quality) => set("quality", quality)}
              onLossless={(lossless) => set("lossless", lossless)}
            />

            <View class="flex-row items-center gap-2">
              <View class="flex-1">
                <Button
                  variant="primary"
                  testID="start"
                  label={running() ? "Converting" : "Start"}
                  busy={running()}
                  icon={running() ? Bolt : PlayerPlay}
                  disabled={!settings().input || running()}
                  onPress={() => void start()}
                />
              </View>
              <If when={running()}>
                <Button
                  icon={X}
                  variant="secondary"
                  accessibilityLabel="Stop"
                  onPress={() => {
                    Convert.cancel();
                    running.set(false);
                    stopPolling();
                  }}
                />
              </If>
              <Button
                icon={FileAnalytics}
                variant="secondary"
                accessibilityLabel="Count files"
                disabled={!settings().input || running()}
                onPress={() => void preview()}
              />
            </View>

            <If when={progress().error}>
              <Text class="text-[11px] text-danger" style={{ fontFamily: mono }}>
                {progress().error}
              </Text>
            </If>
            <If when={scan().error}>
              <Text class="text-[11px] text-danger" style={{ fontFamily: mono }}>
                {scan().error}
              </Text>
            </If>

            <If when={started() && progress().total > 0}>
              <Result
                progress={progress()}
                finished={done()}
                onSave={(format) =>
                  void Convert.saveReport(settings().output || settings().input, format).then((path) =>
                    reportPath.set(path),
                  )
                }
              />
            </If>

            <If when={reportPath()}>
              <Text testID="report-path" class="text-[10px] text-muted-foreground" style={{ fontFamily: mono }}>
                {reportPath()}
              </Text>
            </If>

            <If when={started() && progress().log.length > 0}>
              <LogPanel log={progress().log} />
            </If>

            <AdvancedButton open={advanced()} onPress={() => advanced.update((v) => !v)} />

            <If when={advanced()}>
              <Settings
                settings={settings()}
                disabled={running()}
                set={(key, value) => set(key, value)}
              />
            </If>
          </View>
        </Scroll>
      </View>
    </Window>
  );
}

/* ---------- the screen's parts, each a composition of ui/* ---------- */

/** The window's one line: the name, then the run's counts. */
function TitleBar(props: { progress: Progress; scan: Scan }) {
  return (
    <View
      desktop={{ windowDrag: true }}
      class="flex-row items-center gap-2 border-b border-border bg-card"
      style={{ height: 40, paddingHorizontal: 12 }}
    >
      <Icon icon={Photo} size={14} class="text-primary" />
      <Text class="text-[13px] font-semibold text-foreground" style={{ fontFamily: mono, letterSpacing: -0.2 }}>
        webpify
      </Text>
      <View class="flex-1" />
      <If when={props.progress.total > 0}>
        <Text class="text-[11px] text-muted-foreground" style={{ fontFamily: mono, fontVariant: ["tabular-nums"] }}>
          {`${props.progress.processed}/${props.progress.total}`}
        </Text>
      </If>
      <If when={props.scan.files > 0 && props.progress.total === 0}>
        <Text
          testID="scan-result"
          class="text-[11px] text-muted-foreground"
          style={{ fontFamily: mono, fontVariant: ["tabular-nums"] }}
        >
          {`${props.scan.files} files · ${formatBytes(props.scan.bytes)}`}
        </Text>
      </If>
    </View>
  );
}

/** Two points tall, always present, so a run never moves the layout. */
function ProgressStrip(props: { running: boolean; finished: boolean; percent: number }) {
  return (
    <View class={props.running ? "bg-muted" : "bg-transparent"} style={{ height: 2 }}>
      <If when={props.running}>
        <View class="bg-primary" style={{ height: 2, width: `${props.percent}%` }} />
      </If>
      <If when={!props.running && props.finished}>
        <View class="bg-success" style={{ height: 2, width: "100%" }} />
      </If>
    </View>
  );
}

/** A folder: the platform's own field inside a pressable frame. */
function PathField(props: {
  testID?: string;
  icon: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onPick: (path: string) => void;
}) {
  return (
    <View class="flex-row items-center gap-2 border border-border bg-card rounded-(--radius)" style={{ height: 32, paddingHorizontal: 8 }}>
      <Icon icon={props.icon} size={13} class="text-muted-foreground" />
      <View class="flex-1" style={{ overflow: "hidden" }}>
        <Input
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          readonly={!!props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          onChange={({ value }) => props.onPick(value)}
          class="text-[11px] text-foreground"
          style={{ fontFamily: mono, height: 20, backgroundColor: "transparent" }}
        />
      </View>
      <Chip
        label="Browse"
        selected={false}
        disabled={props.disabled}
        onPress={() => void Picker.folder().then((path) => path && props.onPick(path))}
      />
    </View>
  );
}

function QualityRow(props: {
  quality: number;
  lossless: boolean;
  disabled?: boolean;
  onQuality: (quality: number) => void;
  onLossless: (lossless: boolean) => void;
}) {
  return (
    <View class="flex-row items-center gap-2">
      <Text class="text-[10px] text-muted-foreground" style={{ fontFamily: mono, letterSpacing: 0.7 }}>
        QUALITY
      </Text>
      {PRESETS.map((preset) => (
        <Chip
          testID={`quality-${preset.quality}`}
          label={String(preset.quality)}
          selected={props.quality === preset.quality && !props.lossless}
          disabled={props.disabled || props.lossless}
          onPress={() => props.onQuality(preset.quality)}
        />
      ))}
      <Chip
        testID="quality-lossless"
        label="Lossless"
        selected={props.lossless}
        disabled={props.disabled}
        onPress={() => props.onLossless(!props.lossless)}
      />
    </View>
  );
}

/** The run's outcome: the one large figure on the screen. */
function Result(props: { progress: Progress; finished: boolean; onSave: (format: string) => void }) {
  return (
    <View class="flex-row items-end gap-3 border-t border-border" style={{ paddingTop: 8 }}>
      <Text
        class={`text-[26px] ${props.finished ? "text-success" : "text-foreground"}`}
        style={{ fontFamily: mono, fontVariant: ["tabular-nums"] }}
      >
        {props.finished ? `${percent(props.progress)}%` : `${percent(props.progress)}%`}
      </Text>
      <View class="gap-0.5" style={{ paddingBottom: 3 }}>
        <Text class="text-[10px] text-muted-foreground" style={{ fontFamily: mono }}>
          {props.finished ? "converted" : "progress"}
        </Text>
        <Text class="text-[11px] text-foreground" style={{ fontFamily: mono, fontVariant: ["tabular-nums"] }}>
          {`${props.progress.processed} of ${props.progress.total}${props.progress.failed ? ` · ${props.progress.failed} failed` : ""}`}
        </Text>
      </View>
      <View class="flex-1" />
      <If when={props.finished}>
        <View class="flex-row items-center gap-1" style={{ paddingBottom: 2 }}>
          {["json", "csv", "html"].map((format) => (
            <Chip label={format.toUpperCase()} selected={false} onPress={() => props.onSave(format)} />
          ))}
        </View>
      </If>
    </View>
  );
}

/** The file list: hairlines, no card. */
function LogPanel(props: { log: string[] }) {
  return (
    <View class="border border-border bg-card rounded-(--radius)" style={{ overflow: "hidden" }}>
      <View
        class="flex-row items-center gap-2 border-b border-border"
        style={{ height: 22, paddingHorizontal: 8 }}
      >
        <Text class="text-[10px] text-muted-foreground" style={{ fontFamily: mono, letterSpacing: 0.7 }}>
          FILES
        </Text>
        <View class="flex-1" />
        <Text class="text-[10px] text-muted-foreground" style={{ fontFamily: mono }}>
          saved
        </Text>
      </View>
      {props.log.slice(-200).map((line) => (
        <LogRow line={line} />
      ))}
    </View>
  );
}

function AdvancedButton(props: { open: boolean; onPress: () => void }) {
  return (
    <View style={{ alignSelf: "flex-start" }}>
      <Button
        variant="ghost"
        size="small"
        label="Advanced"
        icon={props.open ? ChevronDown : ChevronRight}
        onPress={props.onPress}
      />
    </View>
  );
}

/** Every advanced setting, grouped by what it decides. */
function Settings(props: {
  settings: Options;
  disabled?: boolean;
  set: <K extends keyof Options>(key: K, value: Options[K]) => void;
}) {
  const s = () => props.settings;
  return (
    <View class="gap-3">
      <Group title="OUTPUT">
        <Field label="format">
          <Chip
            label="WebP"
            selected={s().format === "webp"}
            disabled={props.disabled}
            onPress={() => props.set("format", "webp")}
          />
          <Chip
            label="AVIF"
            selected={s().format === "avif"}
            disabled={props.disabled}
            onPress={() => props.set("format", "avif")}
          />
        </Field>
        <Toggle
          testID="overwrite"
          label="Overwrite existing"
          checked={s().overwrite}
          disabled={props.disabled}
          onChange={(v) => props.set("overwrite", v)}
        />
        <Toggle
          testID="preserve-structure"
          label="Keep folder structure"
          checked={s().preserveStructure}
          disabled={props.disabled}
          onChange={(v) => props.set("preserveStructure", v)}
        />
        <Toggle
          testID="reencode-webp"
          label="Re-encode WebP sources"
          checked={s().reencodeWebp}
          disabled={props.disabled}
          onChange={(v) => props.set("reencodeWebp", v)}
        />
      </Group>

      <Group title="WHICH FILES">
        <Field label="Extensions">
          <NumberBox
            testID="formats"
            value={s().formats}
            placeholder="jpg, png"
            disabled={props.disabled}
            onChange={(v) => props.set("formats", v)}
          />
        </Field>
        <Field label="Skip under">
          <NumberBox
            testID="min-size"
            value={String(s().minSize)}
            suffix="KB"
            disabled={props.disabled}
            onChange={(v) => props.set("minSize", number(v))}
          />
        </Field>
        <Field label="Skip over">
          <NumberBox
            testID="max-size"
            value={String(s().maxSize)}
            suffix="MB"
            disabled={props.disabled}
            onChange={(v) => props.set("maxSize", number(v))}
          />
        </Field>
      </Group>

      <Group title="RUNNING">
        <Field label="Threads">
          <NumberBox
            testID="threads"
            value={String(s().threads)}
            suffix="0 = all"
            disabled={props.disabled}
            onChange={(v) => props.set("threads", number(v))}
          />
        </Field>
        <Field label="After">
          <Chip
            label="Keep"
            selected={s().replaceInput === "off"}
            disabled={props.disabled}
            onPress={() => props.set("replaceInput", "off")}
          />
          <Chip
            label="Recycle"
            selected={s().replaceInput === "recycle"}
            disabled={props.disabled}
            onPress={() => props.set("replaceInput", "recycle")}
          />
          <Chip
            label="Delete"
            selected={s().replaceInput === "delete"}
            disabled={props.disabled}
            onPress={() => props.set("replaceInput", "delete")}
          />
        </Field>
        <If when={s().replaceInput !== "off"}>
          <View class="flex-row items-center gap-1">
            <Icon icon={Trash} size={11} class="text-danger" />
            <Text class="text-[10px] text-danger" style={{ fontFamily: mono }}>
              source files are removed after a successful conversion
            </Text>
          </View>
        </If>
      </Group>
    </View>
  );
}

/** A narrow numeric field with its unit after it. */
function NumberBox(props: {
  testID?: string;
  value: string;
  placeholder?: string;
  suffix?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <View class="flex-row items-center gap-1" style={{ width: props.suffix ? 108 : 160 }}>
      <View class="flex-1">
        <Input
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          readonly={!!props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          onChange={({ value }) => props.onChange(value)}
          class="text-[11px] text-foreground"
          style={{ fontFamily: mono, height: 20 }}
        />
      </View>
      <If when={!!props.suffix}>
        <Text class="text-[10px] text-muted-foreground" style={{ fontFamily: mono }}>
          {props.suffix}
        </Text>
      </If>
    </View>
  );
}

/** One log line: the path dim, the figure in the success colour. */
function LogRow(props: { line: string }) {
  // `path: saved 59%` — the core's own wording; split it for the two columns.
  const at = props.line.lastIndexOf(": saved ");
  const path = at >= 0 ? props.line.slice(0, at) : props.line;
  const tail = at >= 0 ? props.line.slice(at + 2) : "";
  return (
    <View class="flex-row items-center gap-2 border-t border-border" style={{ height: 20, paddingHorizontal: 8 }}>
      <Text class="text-[10px] text-muted-foreground flex-1" style={{ fontFamily: mono }}>
        {shortPath(path)}
      </Text>
      <Text class="text-[10px] text-success" style={{ fontFamily: mono, fontVariant: ["tabular-nums"] }}>
        {tail}
      </Text>
    </View>
  );
}

function shortPath(path: string): string {
  const name = path.split(/[\\/]/).pop() || path;
  const parent = path.slice(0, path.length - name.length).replace(/[\\/]$/, "");
  const dir = parent.split(/[\\/]/).pop() || "";
  return dir ? `${dir}/${name}` : name;
}

function savedPercent(p: Progress): string {
  if (p.total === 0) return "0%";
  return `${percent(p)}%`;
}

function number(text: string): number {
  const parsed = Number(text.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${bytes} B`;
}

mount(App);
