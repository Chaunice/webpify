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
            <View class="gap-1">
              <Text class="text-2xl font-semibold text-foreground">Webpify</Text>
              <Text class="text-sm text-muted-foreground">Batch convert images to WebP</Text>
            </View>

            <View class="gap-4 rounded-(--radius) border border-border bg-card p-4">
              <Folder
                label="Source folder"
                testID="input-folder"
                value={settings().input}
                placeholder="Choose a folder of images"
                disabled={running()}
                onPick={(path) => set("input", path)}
              />
              <Folder
                label="Output folder"
                testID="output-folder"
                value={settings().output}
                placeholder={
                  settings().input
                    ? `${settings().input}/webp_output`
                    : "Alongside the source, in webp_output"
                }
                disabled={running()}
                onPick={(path) => set("output", path)}
              />
            </View>

            <View class="gap-3 rounded-(--radius) border border-border bg-card p-4">
              <View class="flex-row items-center justify-between">
                <Text class="text-sm text-muted-foreground">Quality</Text>
                <Text class="text-sm font-medium text-foreground">
                  {settings().lossless ? "lossless" : settings().quality}
                </Text>
              </View>
              <View class="flex-row flex-wrap gap-2">
                {QUALITY_PRESETS.map((preset) => (
                  <Choice
                    label={`${preset.label} · ${preset.quality}`}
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
              <Text class="text-xs text-muted-foreground">
                {settings().lossless
                  ? "Pixel-perfect output. Usually larger than the source, and slower."
                  : "Higher keeps more detail. 80 is the usual compromise."}
              </Text>
            </View>

            <View class="rounded-(--radius) border border-border bg-card">
              <View
                role="button"
                class="flex-row items-center justify-between p-4 active:bg-accent"
                onPress={() => settingsOpen.update((v) => !v)}
              >
                <Text class="text-sm text-foreground">Advanced settings</Text>
                <Text class="text-sm text-muted-foreground">{settingsOpen() ? "Hide" : "Show"}</Text>
              </View>

              <If when={settingsOpen()}>
                <View class="gap-4 border-t border-border p-4">
                  <Row label="Output format" hint="AVIF is smaller but much slower, and has no lossless mode.">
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
                    hint="Off, a file that already has an output is skipped."
                    testID="overwrite"
                    checked={settings().overwrite}
                    disabled={running()}
                    onChange={(v) => set("overwrite", v)}
                  />
                  <Toggle
                    label="Keep folder structure"
                    hint="Reproduce the source's subdirectories under the output."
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

                  <Row label="Formats" hint="Comma-separated extensions, or empty for every supported one.">
                    <Input
                      testID="formats"
                      value={settings().formats}
                      placeholder="jpg, png, tiff"
                      readonly={running()}
                      autoCorrect={false}
                      autoCapitalize="none"
                      onChange={({ value }) => set("formats", value)}
                      class="w-56 rounded-(--radius) border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
                    />
                  </Row>

                  <Row label="Skip smaller than" hint="In KB. 0 keeps every size.">
                    <NumberField testID="min-size" value={settings().minSize} onChange={(v) => set("minSize", v)} />
                  </Row>
                  <Row label="Skip larger than" hint="In MB. 0 means no limit.">
                    <NumberField testID="max-size" value={settings().maxSize} onChange={(v) => set("maxSize", v)} />
                  </Row>
                  <Row label="Threads" hint="0 uses every core.">
                    <NumberField testID="threads" value={settings().threads} onChange={(v) => set("threads", v)} />
                  </Row>

                  <Row label="After converting" hint="What to do with each source once its output is written.">
                    <Segmented
                      value={settings().replaceInput}
                      options={[
                        { value: "off", title: "Keep the source" },
                        { value: "recycle", title: "Move to the recycle bin" },
                        { value: "delete", title: "Delete it" },
                      ]}
                      disabled={running()}
                      onChange={(value) => set("replaceInput", value)}
                    />
                  </Row>

                  <If when={settings().replaceInput !== "off"}>
                    <Text class="text-xs text-destructive">
                      Sources will be removed once their conversion succeeds. This cannot be undone.
                    </Text>
                  </If>
                </View>
              </If>
            </View>

            <View class="flex-row items-center gap-3">
              <View
                role="button"
                classList={{
                  "rounded-(--radius) bg-primary px-5 py-2.5 active:opacity-90": !running(),
                  "rounded-(--radius) bg-muted px-5 py-2.5": running(),
                  "opacity-50": !settings().input,
                }}
                disabled={!settings().input || running()}
                onPress={() => void start()}
              >
                <Text
                  classList={{
                    "text-sm font-medium text-primary-foreground": !running(),
                    "text-sm font-medium text-muted-foreground": running(),
                  }}
                >
                  {running() ? "Converting…" : "Start"}
                </Text>
              </View>

              <View
                role="button"
                classList={{
                  "rounded-(--radius) border border-border px-4 py-2.5 active:bg-accent": true,
                  "opacity-50": !settings().input || running(),
                }}
                disabled={!settings().input || running()}
                onPress={() => void preview()}
              >
                <Text class="text-sm text-foreground">Count files</Text>
              </View>

              <If when={running()}>
                <View
                  role="button"
                  class="rounded-(--radius) border border-border px-4 py-2.5 active:bg-accent"
                  onPress={() => {
                    Convert.cancel();
                    running.set(false);
                    stopPolling();
                  }}
                >
                  <Text class="text-sm text-foreground">Stop</Text>
                </View>
              </If>

              <View class="flex-1" />
              <Text class="text-sm text-muted-foreground">{statusLine(progress())}</Text>
            </View>

            <If when={scan().error}>
              <View class="rounded-(--radius) bg-destructive/10 p-3">
                <Text class="text-sm text-destructive">{scan().error}</Text>
              </View>
            </If>
            <If when={!scan().error && scan().files > 0}>
              <Text testID="scan-result" class="text-sm text-muted-foreground">
                {`${scan().files} files, ${formatBytes(scan().bytes)} in total`}
              </Text>
            </If>

            <If when={progress().error}>
              <View class="rounded-(--radius) bg-destructive/10 p-3">
                <Text class="text-sm text-destructive">{progress().error}</Text>
              </View>
            </If>

            <If when={progress().total > 0}>
              <View class="gap-2">
                <View class="h-1.5 overflow-hidden rounded-full bg-muted">
                  <View
                    class="h-1.5 rounded-full bg-primary"
                    style={{ width: `${percent(progress())}%` }}
                  />
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-muted-foreground">{countsLine(progress())}</Text>
                  <Text class="text-xs text-muted-foreground">{percent(progress())}%</Text>
                </View>
              </View>
            </If>

            <If when={started() && progress().done >= 1 && !progress().error}>
              <View class="gap-2">
                <Text class="text-sm text-muted-foreground">Save a report</Text>
                <View class="flex-row gap-2">
                  {["json", "csv", "html"].map((format) => (
                    <View
                      role="button"
                      class="rounded-(--radius) border border-border px-3 py-2 active:bg-accent"
                      onPress={() =>
                        void Convert.saveReport(settings().output || settings().input, format).then(
                          (path) => reportPath.set(path),
                        )
                      }
                    >
                      <Text class="text-sm text-foreground">{format.toUpperCase()}</Text>
                    </View>
                  ))}
                </View>
                <If when={reportPath()}>
                  <Text testID="report-path" class="text-xs font-mono text-muted-foreground break-all">
                    {reportPath()}
                  </Text>
                </If>
              </View>
            </If>

            <If when={started()}>
              <View class="gap-2">
                <Text class="text-sm text-muted-foreground">Log</Text>
                <View class="rounded-(--radius) border border-border bg-muted p-2">
                  <View class="gap-1">
                    <If when={progress().log.length === 0}>
                      <Text class="text-xs text-muted-foreground">No files yet</Text>
                    </If>
                    {progress().log.map((line) => (
                      <Text class="text-xs font-mono text-foreground">{line}</Text>
                    ))}
                  </View>
                </View>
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
    <View class="gap-1.5">
      <Text class="text-sm text-muted-foreground">{props.label}</Text>
      <View class="flex-row items-center gap-2">
        <Input
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          readonly={!!props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          onChange={({ value }) => props.onPick(value)}
          classList={{
            "flex-1 rounded-(--radius) border border-input bg-background px-3 py-2 text-sm text-foreground font-mono": true,
            "opacity-50": props.disabled,
          }}
        />
        <View
          role="button"
          classList={{
            "rounded-(--radius) border border-border px-3 py-2 active:bg-accent": true,
            "opacity-50": props.disabled,
          }}
          disabled={props.disabled}
          onPress={() => void Picker.folder().then((path) => path && props.onPick(path))}
        >
          <Text class="text-sm text-foreground">Browse</Text>
        </View>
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
 * (`app.layout` returns null for it on every target tested), so the app draws
 * its own; the row around it takes the press.
 */
function Track(props: { checked: boolean }) {
  return (
    <View
      classList={{
        "h-6 w-11 rounded-full p-0.5": true,
        "bg-primary": props.checked,
        "bg-secondary border border-border": !props.checked,
      }}
    >
      <View
        classList={{
          "h-5 w-5 rounded-full": true,
          "bg-primary-foreground": props.checked,
          "bg-muted-foreground": !props.checked,
        }}
        style={{ marginLeft: props.checked ? 20 : 0 }}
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
    <View class="flex-row flex-wrap gap-2">
      {props.options.map((option) => (
        <View
          role="button"
          classList={{
            "rounded-(--radius) border px-3.5 py-2 active:opacity-90": true,
            "border-primary bg-primary": props.value === option.value,
            "border-border bg-secondary": props.value !== option.value,
            "opacity-40": props.disabled,
          }}
          disabled={props.disabled}
          onPress={() => props.onChange(option.value)}
        >
          <Text
            classList={{
              "text-sm": true,
              "font-medium text-primary-foreground": props.value === option.value,
              "text-secondary-foreground": props.value !== option.value,
            }}
          >
            {option.title}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Row(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="gap-1.5">
      <Text class="text-sm text-foreground">{props.label}</Text>
      <If when={props.hint}>
        <Text class="text-xs text-muted-foreground">{props.hint}</Text>
      </If>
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
        "flex-row items-center justify-between gap-4 rounded-(--radius) p-1 -m-1 active:bg-accent": true,
        "opacity-50": props.disabled,
      }}
      onPress={() => props.onChange(!props.checked)}
    >
      <View class="flex-1 gap-0.5">
        <Text class="text-sm text-foreground">{props.label}</Text>
        <If when={props.hint}>
          <Text class="text-xs text-muted-foreground">{props.hint}</Text>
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
      class="w-24 rounded-(--radius) border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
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
