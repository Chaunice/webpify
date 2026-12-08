import { mount, signal, Text, View, Scroll } from "nsh";
import { Window } from "nsh/desktop";
import type { JSX } from "nsh/types";
import { Input } from "nsh/base";
import { Convert, Picker, Options, Progress, Scan } from "webpify-native";


const QUALITY_PRESETS = [
  { label: "Smaller", quality: 65 },
  { label: "Balanced", quality: 80 },
  { label: "Sharper", quality: 90 },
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
  const settingsOpen = signal(false);

  // Any change invalidates the last scan: it described the old settings.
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

  return (
    <Window id="main">
      <View class="flex-1 bg-background">
        <Scroll class="flex-1">
          <View class="p-6 gap-5">
            {/* A toolbar, not a hero: the name, then the one number that
              matters before a run, on a single line with the paths. */}
            <View class="flex-row items-baseline justify-between">
              <Text class="text-[15px] font-semibold tracking-tight text-foreground">
                Webpify
              </Text>
              <If when={scan().files > 0}>
                <Text
                  testID="scan-result"
                  class="text-xs text-muted-foreground"
                  style={{ fontVariant: "tabular-nums" }}
                >
                  {`${scan().files} files · ${formatBytes(scan().bytes)}`}
                </Text>
              </If>
            </View>

            <View class="gap-3">
              <Folder
                label="Source"
                testID="input-folder"
                value={settings().input}
                placeholder="Choose a folder of images"
                disabled={running()}
                onPick={(path) => set("input", path)}
              />
              <Folder
                label="Output"
                testID="output-folder"
                value={settings().output}
                placeholder={
                  settings().input
                    ? `${settings().input}/webp_output`
                    : "Alongside the source"
                }
                disabled={running()}
                onPick={(path) => set("output", path)}
              />
            </View>

            <View class="flex-row items-center justify-between gap-4 rounded-(--radius) border border-border bg-card px-3 py-2.5">
              <View class="gap-0.5">
                <Text class="text-xs text-foreground">Quality</Text>
                <Text class="text-[11px] leading-tight text-muted-foreground">
                  {settings().lossless
                    ? "Pixel-perfect. Usually larger than the source, and slower."
                    : "Higher keeps more detail."}
                </Text>
              </View>
              <View class="flex-row flex-wrap justify-end gap-1.5">
                {QUALITY_PRESETS.map((preset) => (
                  <Choice
                    label={String(preset.quality)}
                    testID={`quality-${preset.quality}`}
                    selected={settings().quality === preset.quality && !settings().lossless}
                    disabled={running() || settings().lossless}
                    onPress={() => set("quality", preset.quality)}
                  />
                ))}
                <Choice
                  label="Lossless"
                  testID="quality-lossless"
                  selected={settings().lossless}
                  disabled={running()}
                  onPress={() => set("lossless", !settings().lossless)}
                />
              </View>
            </View>

            <View class="rounded-(--radius) border border-border bg-card">
              <View
                role="button"
                class="flex-row items-center justify-between px-3 py-2.5 active:bg-accent"
                onPress={() => settingsOpen.update((v) => !v)}
              >
                <Text class="text-xs font-medium text-foreground">Advanced</Text>
                <Text class="text-xs text-muted-foreground">{settingsOpen() ? "Hide" : "Show"}</Text>
              </View>

              <If when={settingsOpen()}>
                <View class="border-t border-border px-3 py-3">
                  <View class="gap-2.5">
                    <Text class="pt-1 text-[11px] font-medium text-muted-foreground">Output</Text>
                    <Row label="Format" hint="AVIF is smaller and slower; it has no lossless mode.">
                      <Segmented
                        value={settings().format}
                        options={[
                          { value: "webp", title: "WebP" },
                          { value: "avif", title: "AVIF" },
                        ]}
                        disabled={running()}
                        onChange={(value) => set("format", value)}
                      />
                    </Row>
                    <Toggle
                      label="Overwrite existing files"
                      hint="Off, a file with an output is skipped."
                      testID="overwrite"
                      checked={settings().overwrite}
                      disabled={running()}
                      onChange={(v) => set("overwrite", v)}
                    />
                    <Toggle
                      label="Keep folder structure"
                      hint="Reproduce subdirectories under the output."
                      testID="preserve-structure"
                      checked={settings().preserveStructure}
                      disabled={running()}
                      onChange={(v) => set("preserveStructure", v)}
                    />
                    <Toggle
                      label="Re-encode existing WebP"
                      hint="Off, .webp sources are left alone."
                      testID="reencode-webp"
                      checked={settings().reencodeWebp}
                      disabled={running()}
                      onChange={(v) => set("reencodeWebp", v)}
                    />

                    <View class="my-1 h-px bg-border" />

                    <Text class="pt-1 text-[11px] font-medium text-muted-foreground">Which files</Text>
                    <Row label="Extensions" hint="Empty reads every supported format.">
                      <Input
                        testID="formats"
                        value={settings().formats}
                        placeholder="jpg, png"
                        readonly={running()}
                        autoCorrect={false}
                        autoCapitalize="none"
                        onChange={({ value }) => set("formats", value)}
                        class="w-40 shrink-0 rounded-(--radius) border border-input bg-card px-2 py-1 text-xs font-mono text-foreground"
                      />
                    </Row>
                    <Row label="Skip under" hint="KB. 0 keeps every size.">
                      <NumberField testID="min-size" value={settings().minSize} onChange={(v) => set("minSize", v)} />
                    </Row>
                    <Row label="Skip over" hint="MB. 0 means no limit.">
                      <NumberField testID="max-size" value={settings().maxSize} onChange={(v) => set("maxSize", v)} />
                    </Row>

                    <View class="my-1 h-px bg-border" />

                    <Text class="pt-1 text-[11px] font-medium text-muted-foreground">Running</Text>
                    <Row label="Threads" hint="0 uses every core.">
                      <NumberField testID="threads" value={settings().threads} onChange={(v) => set("threads", v)} />
                    </Row>
                    <Row label="After converting" hint="What happens to each source once its output is written.">
                      <Segmented
                        value={settings().replaceInput}
                        options={[
                          { value: "off", title: "Keep" },
                          { value: "recycle", title: "Recycle" },
                          { value: "delete", title: "Delete" },
                        ]}
                        disabled={running()}
                        onChange={(value) => set("replaceInput", value)}
                      />
                    </Row>
                    <If when={settings().replaceInput !== "off"}>
                      <Text class="text-[11px] text-destructive">
                        Sources are removed once their conversion succeeds. This cannot be undone.
                      </Text>
                    </If>
                  </View>
                </View>
              </If>
            </View>

            <View class="flex-row items-center gap-2">
              <View
                role="button"
                classList={{
                  "rounded-(--radius) bg-primary px-4 py-2 active:opacity-90": !running(),
                  "rounded-(--radius) bg-muted px-4 py-2": running(),
                  "opacity-50": !settings().input,
                }}
                disabled={!settings().input || running()}
                onPress={() => void start()}
              >
                <Text
                  classList={{
                    "text-xs font-medium text-primary-foreground": !running(),
                    "text-xs font-medium text-muted-foreground": running(),
                  }}
                >
                  {running() ? "Converting…" : "Start"}
                </Text>
              </View>

              <If when={running()}>
                <View
                  role="button"
                  class="rounded-(--radius) border border-border px-3 py-2 active:bg-accent"
                  onPress={() => {
                    Convert.cancel();
                    running.set(false);
                    stopPolling();
                  }}
                >
                  <Text class="text-xs text-foreground">Stop</Text>
                </View>
              </If>

              <View class="flex-1" />

              <View
                role="button"
                classList={{
                  "rounded-(--radius) px-2 py-2 active:bg-accent": true,
                  "opacity-40": !settings().input || running(),
                }}
                disabled={!settings().input || running()}
                onPress={() => void preview()}
              >
                <Text class="text-xs text-muted-foreground">Count files</Text>
              </View>
            </View>

            <If when={scan().error}>
              <Text class="text-xs text-destructive">{scan().error}</Text>
            </If>

            <If when={progress().error}>
              <Text class="text-xs text-destructive">{progress().error}</Text>
            </If>

            <If when={progress().total > 0}>
              <View class="gap-1.5">
                <View class="h-1 overflow-hidden rounded-full bg-muted">
                  <View
                    class="h-1 rounded-full bg-primary"
                    style={{ width: `${percent(progress())}%` }}
                  />
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: "tabular-nums" }}>
                    {countsLine(progress())}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground" style={{ fontVariant: "tabular-nums" }}>
                    {`${percent(progress())}%`}
                  </Text>
                </View>
              </View>
            </If>

            <If when={started() && progress().done >= 1 && !progress().error}>
              <View class="flex-row items-center gap-2">
                <Text class="text-[11px] text-muted-foreground">Report</Text>
                {["json", "csv", "html"].map((format) => (
                  <View
                    role="button"
                    class="rounded-(--radius) px-1.5 py-1 active:bg-accent"
                    onPress={() =>
                      void Convert.saveReport(settings().output || settings().input, format).then(
                        (path) => reportPath.set(path),
                      )
                    }
                  >
                    <Text class="text-[11px] font-medium text-foreground">{format.toUpperCase()}</Text>
                  </View>
                ))}
              </View>
            </If>

            <If when={reportPath()}>
              <Text
                testID="report-path"
                class="text-[11px] font-mono text-muted-foreground"
              >
                {reportPath()}
              </Text>
            </If>

            {/* The log is evidence, not a control: it appears once there is
                something to read, and fills whatever height is left. */}
            <If when={started() && progress().log.length > 0}>
              <View class="flex-1 overflow-hidden rounded-(--radius) border border-border bg-card">
                <Scroll class="flex-1">
                  <View class="gap-0.5 p-2">
                    {progress().log.map((line) => (
                      <Text class="text-[11px] font-mono text-muted-foreground">{line}</Text>
                    ))}
                  </View>
                </Scroll>
              </View>
            </If>
          </View>
        </Scroll>
      </View>
    </Window>
  );
}

function countsLine(p: Progress): string {
  if (p.done >= 1) return p.summary;
  return `${p.processed} of ${p.total}${p.failed ? ` · ${p.failed} failed` : ""}`;
}

function statusLine(p: Progress): string {
  if (p.error) return "Failed";
  if (p.done >= 1) return "Done";
  if (p.total > 0) return "Working";
  return "";
}

function Folder(props: {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  testID?: string;
  onPick: (path: string) => void;
}) {
  return (
    <View class="flex-row items-center gap-3">
      {/* A fixed label column, so the two fields line up as one block: the
          compact layout's whole point is that rows align. */}
      <Text class="w-14 shrink-0 text-xs text-muted-foreground">{props.label}</Text>
      <Input
        testID={props.testID}
        value={props.value}
        placeholder={props.placeholder}
        readonly={!!props.disabled}
        autoCorrect={false}
        autoCapitalize="none"
        onChange={({ value }) => props.onPick(value)}
        classList={{
          "flex-1 rounded-(--radius) border border-input bg-card px-2.5 py-1.5 text-xs font-mono text-foreground": true,
          "opacity-50": props.disabled,
        }}
      />
      <View
        role="button"
        classList={{
          "shrink-0 rounded-(--radius) border border-border px-2.5 py-1.5 active:bg-accent": true,
          "opacity-50": props.disabled,
        }}
        disabled={props.disabled}
        onPress={() => void Picker.folder().then((path) => path && props.onPick(path))}
      >
        <Text class="text-xs text-foreground">Browse</Text>
      </View>
    </View>
  );
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${bytes} B`;
}

/**
 * A switch, drawn from views. NSH 0.8.1's `Switch` lays out at zero size
 * (`app.layout` returns null for it on every target tried), so the app draws
 * its own; the row around it takes the press.
 */
function Track(props: { checked: boolean }) {
  return (
    <View
      classList={{
        "h-5 w-9 shrink-0 rounded-full p-0.5": true,
        "bg-primary": props.checked,
        "bg-secondary border border-border": !props.checked,
      }}
    >
      <View
        classList={{
          "h-4 w-4 rounded-full": true,
          "bg-primary-foreground": props.checked,
          "bg-muted-foreground": !props.checked,
        }}
        style={{ marginLeft: props.checked ? 16 : 0 }}
      />
    </View>
  );
}

/**
 * A pick-one control, drawn from views. `Select` lays out at zero size in NSH
 * 0.8.1, so the choices are chips, which also take one press instead of two.
 */
function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; title: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <View class="flex-row flex-wrap gap-1.5">
      {props.options.map((option) => (
        <View
          role="button"
          classList={{
            "rounded-(--radius) border px-2.5 py-1 active:opacity-90": true,
            "border-primary bg-primary": props.value === option.value,
            "border-border bg-card": props.value !== option.value,
            "opacity-40": props.disabled,
          }}
          disabled={props.disabled}
          onPress={() => props.onChange(option.value)}
        >
          <Text
            classList={{
              "text-xs": true,
              "font-medium text-primary-foreground": props.value === option.value,
              "text-foreground": props.value !== option.value,
            }}
          >
            {option.title}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A labelled row: one setting, its value on the right. */
function Row(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center justify-between gap-4">
      <View class="flex-1 gap-0.5">
        <Text class="text-xs text-foreground">{props.label}</Text>
        <If when={props.hint}>
          <Text class="text-[11px] leading-tight text-muted-foreground">{props.hint}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

function Toggle(props: {
  label: string;
  hint?: string;
  testID?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      classList={{
        "flex-row items-center justify-between gap-4 rounded-(--radius) py-1 active:opacity-90": true,
        "opacity-50": props.disabled,
      }}
      onPress={() => props.onChange(!props.checked)}
    >
      <View class="flex-1 gap-0.5">
        <Text class="text-xs text-foreground">{props.label}</Text>
        <If when={props.hint}>
          <Text class="text-[11px] leading-tight text-muted-foreground">{props.hint}</Text>
        </If>
      </View>
      <Track checked={props.checked} />
    </View>
  );
}

function NumberField(props: { testID?: string; value: number; onChange: (value: number) => void }) {
  return (
    <Input
      testID={props.testID}
      value={String(props.value)}
      autoCorrect={false}
      autoCapitalize="none"
      onChange={({ value }) => {
        const parsed = Number(value.replace(/[^0-9.]/g, ""));
        props.onChange(Number.isFinite(parsed) ? parsed : 0);
      }}
      class="w-16 shrink-0 rounded-(--radius) border border-input bg-card px-2 py-1 text-xs font-mono text-foreground"
      style={{ fontVariant: "tabular-nums" }}
    />
  );
}

function Choice(props: { label: string; testID?: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      classList={{
        "rounded-(--radius) border px-3.5 py-2 active:opacity-90": true,
        "border-primary bg-primary": props.selected,
        "border-border bg-secondary": !props.selected,
        "opacity-40": props.disabled,
      }}
      disabled={props.disabled}
      onPress={props.onPress}
    >
      <Text
        classList={{
          "text-sm": true,
          "font-medium text-primary-foreground": props.selected,
          "text-secondary-foreground": !props.selected,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

mount(App);
