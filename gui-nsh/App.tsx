import { mount, signal, Text, View, Scroll, platform, reduceMotion } from "nsh";
import { Window } from "nsh/desktop";
import type { JSX } from "nsh/types";
import { Input } from "nsh/base";
import { Icon } from "nsh-icon";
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

const C = {
  bg: "#0b0b0c",
  panel: "#111112",
  raised: "#17171a",
  line: "#26262b",
  text: "#ecedf0",
  muted: "#85858f",
  accent: "#5b9cf8",
  good: "#4ade80",
  bad: "#f87171",
};

const finish = { boxShadow: "inset 0 1px 0 rgba(255,255,255,0.04)" };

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
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {}
        <View
          desktop={{ windowDrag: true }}
          style={{
            height: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            borderBottomWidth: 1,
            borderColor: C.line,
            backgroundColor: C.panel,
            ...finish,
          }}
        >
          <Icon icon={Photo} size={15} class="text-[#5b9cf8]" />
          <Text style={{ fontFamily: mono, fontSize: 13, fontWeight: "600", letterSpacing: -0.3, color: C.text }}>
            webpify
          </Text>
          <View style={{ flex: 1 }} />
          <If when={progress().total > 0}>
            <Text style={{ fontFamily: mono, fontSize: 11, color: C.muted, fontVariant: ["tabular-nums"] }}>
              {`${progress().processed}/${progress().total}`}
            </Text>
          </If>
          <If when={scan().files > 0 && progress().total === 0}>
            <Text
              testID="scan-result"
              style={{ fontFamily: mono, fontSize: 11, color: C.muted, fontVariant: ["tabular-nums"] }}
            >
              {`${scan().files} files · ${formatBytes(scan().bytes)}`}
            </Text>
          </If>
        </View>

        {}
        <View style={{ height: 2, backgroundColor: running() ? C.line : "transparent" }}>
          <If when={running()}>
            <View
              style={{
                height: 2,
                width: `${percent(progress())}%`,
                backgroundColor: C.accent,
              }}
            />
          </If>
          <If when={!running() && done()}>
            <View style={{ height: 2, width: "100%", backgroundColor: C.good }} />
          </If>
        </View>

        <Scroll style={{ flex: 1 }}>
          <View style={{ padding: 14, gap: 10 }}>
            <PathRow
              icon={Folder}
              label="from"
              testID="input-folder"
              value={settings().input}
              placeholder="no folder chosen"
              disabled={running()}
              onPick={(path) => set("input", path)}
            />
            <PathRow
              icon={FolderOpen}
              label="to"
              testID="output-folder"
              value={settings().output}
              placeholder={settings().input ? "webp_output" : "next to the source"}
              disabled={running()}
              onPick={(path) => set("output", path)}
            />

            {}
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ fontFamily: mono, fontSize: 10, letterSpacing: 0.8, color: C.muted }}>
                  QUALITY
                </Text>
                <View style={{ flex: 1 }} />
                <Text style={{ fontFamily: mono, fontSize: 11, color: settings().lossless ? C.accent : C.text }}>
                  {settings().lossless ? "lossless" : String(settings().quality)}
                </Text>
              </View>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {PRESETS.map((preset) => (
                  <Chip
                    label={`${preset.label} ${preset.quality}`}
                    testID={`quality-${preset.quality}`}
                    selected={settings().quality === preset.quality && !settings().lossless}
                    disabled={running() || settings().lossless}
                    onPress={() => set("quality", preset.quality)}
                  />
                ))}
                <Chip
                  label="Lossless"
                  testID="quality-lossless"
                  selected={settings().lossless}
                  disabled={running()}
                  onPress={() => set("lossless", !settings().lossless)}
                />
              </View>
            </View>

            {}
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <View
                role="button"
                accessibilityLabel="Start conversion"
                onPress={() => void start()}
                onPressDown={() => undefined}
                disabled={!settings().input || running()}
                hoverStyle={{ backgroundColor: "#6aa6ff" }}
                activeStyle={{ backgroundColor: "#4a8ae8" }}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 7,
                  height: 34,
                  borderRadius: 6,
                  backgroundColor: C.accent,
                  opacity: !settings().input || running() ? 0.45 : 1,
                  cursor: !settings().input || running() ? "default" : "pointer",
                  ...finish,
                }}
              >
                <Icon icon={running() ? Bolt : PlayerPlay} size={14} class="text-white" />
                <Text style={{ fontFamily: mono, fontSize: 12, fontWeight: "600", color: "#ffffff" }}>
                  {running() ? "Converting…" : "Start"}
                </Text>
              </View>

              <If when={running()}>
                <IconAction
                  icon={X}
                  label="Stop"
                  onPress={() => {
                    Convert.cancel();
                    running.set(false);
                    stopPolling();
                  }}
                />
              </If>

              <IconAction
                icon={FileAnalytics}
                label="Count files"
                disabled={!settings().input || running()}
                onPress={() => void preview()}
              />
            </View>

            <If when={progress().error}>
              <Text style={{ fontFamily: mono, fontSize: 11, color: C.bad }}>{progress().error}</Text>
            </If>
            <If when={scan().error}>
              <Text style={{ fontFamily: mono, fontSize: 11, color: C.bad }}>{scan().error}</Text>
            </If>

            {}
            <If when={started() && progress().total > 0}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-end",
                  gap: 10,
                  paddingTop: 6,
                  borderTopWidth: 1,
                  borderColor: C.line,
                }}
              >
                <Text
                  style={{
                    fontFamily: mono,
                    fontSize: 26,
                    fontWeight: "500",
                    color: done() ? C.good : C.text,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {done() ? savedPercent(progress()) : `${percent(progress())}%`}
                </Text>
                <View style={{ paddingBottom: 4, gap: 1 }}>
                  <Text style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>
                    {done() ? "smaller" : "converted"}
                  </Text>
                  <Text style={{ fontFamily: mono, fontSize: 11, color: C.text, fontVariant: ["tabular-nums"] }}>
                    {`${progress().processed} of ${progress().total}${progress().failed ? ` · ${progress().failed} failed` : ""}`}
                  </Text>
                </View>
                <View style={{ flex: 1 }} />
                <If when={done()}>
                  <View style={{ flexDirection: "row", gap: 4, paddingBottom: 2 }}>
                    {["json", "csv", "html"].map((format) => (
                      <View
                        role="button"
                        onPress={() =>
                          void Convert.saveReport(settings().output || settings().input, format).then((path) =>
                            reportPath.set(path),
                          )
                        }
                        hoverStyle={{ backgroundColor: C.raised }}
                        style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 3, cursor: "pointer" }}
                      >
                        <Text style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>
                          {format.toUpperCase()}
                        </Text>
                      </View>
                    ))}
                  </View>
                </If>
              </View>
            </If>

            <If when={reportPath()}>
              <Text testID="report-path" style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>
                {reportPath().replace(/^.*[\\/]/, "…/")}
              </Text>
            </If>

            {}
            <If when={started() && progress().log.length > 0}>
              <View
                style={{
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: C.line,
                  backgroundColor: C.panel,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 10,
                    height: 26,
                    borderBottomWidth: 1,
                    borderColor: C.line,
                  }}
                >
                  <Text style={{ fontFamily: mono, fontSize: 10, letterSpacing: 0.8, color: C.muted }}>
                    FILES
                  </Text>
                  <View style={{ flex: 1 }} />
                  <Text style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>saved</Text>
                </View>
                <View>
                  {progress().log.slice(-200).map((line) => (
                    <LogRow line={line} />
                  ))}
                </View>
              </View>
            </If>

            <View
              role="button"
              onPress={() => advanced.update((v) => !v)}
              hoverStyle={{ backgroundColor: C.raised }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                alignSelf: "flex-start",
                paddingVertical: 4,
                paddingHorizontal: 4,
                marginLeft: -4,
                borderRadius: 3,
                cursor: "pointer",
              }}
            >
              <Icon icon={advanced() ? ChevronDown : ChevronRight} size={11} class="text-[#85858f]" />
              <Text style={{ fontFamily: mono, fontSize: 11, color: C.muted }}>Advanced</Text>
            </View>

            <If when={advanced()}>
              <View style={{ gap: 10, paddingLeft: 4 }}>
                <Group title="OUTPUT">
                  <Field label="format">
                    <Chip
                      label="WebP"
                      selected={settings().format === "webp"}
                      disabled={running()}
                      onPress={() => set("format", "webp")}
                    />
                    <Chip
                      label="AVIF"
                      selected={settings().format === "avif"}
                      disabled={running()}
                      onPress={() => set("format", "avif")}
                    />
                  </Field>
                  <Toggle
                    label="overwrite existing"
                    testID="overwrite"
                    checked={settings().overwrite}
                    disabled={running()}
                    onChange={(v) => set("overwrite", v)}
                  />
                  <Toggle
                    label="keep folder structure"
                    testID="preserve-structure"
                    checked={settings().preserveStructure}
                    disabled={running()}
                    onChange={(v) => set("preserveStructure", v)}
                  />
                  <Toggle
                    label="re-encode webp sources"
                    testID="reencode-webp"
                    checked={settings().reencodeWebp}
                    disabled={running()}
                    onChange={(v) => set("reencodeWebp", v)}
                  />
                </Group>

                <Group title="WHICH FILES">
                  <Field label="extensions">
                    <View style={{ width: 132 }}>
                      <SmallInput
                        testID="formats"
                        value={settings().formats}
                        placeholder="jpg, png"
                        disabled={running()}
                        onChange={(v) => set("formats", v)}
                      />
                    </View>
                  </Field>
                  <Field label="skip under">
                    <View style={{ width: 60 }}>
                      <SmallInput
                        testID="min-size"
                        value={String(settings().minSize)}
                        suffix="KB"
                        disabled={running()}
                        onChange={(v) => set("minSize", number(v))}
                      />
                    </View>
                  </Field>
                  <Field label="skip over">
                    <View style={{ width: 60 }}>
                      <SmallInput
                        testID="max-size"
                        value={String(settings().maxSize)}
                        suffix="MB"
                        disabled={running()}
                        onChange={(v) => set("maxSize", number(v))}
                      />
                    </View>
                  </Field>
                </Group>

                <Group title="RUNNING">
                  <Field label="threads">
                    <View style={{ width: 60 }}>
                      <SmallInput
                        testID="threads"
                        value={String(settings().threads)}
                        suffix="0 = all"
                        disabled={running()}
                        onChange={(v) => set("threads", number(v))}
                      />
                    </View>
                  </Field>
                  <Field label="after">
                    <Chip
                      label="keep"
                      selected={settings().replaceInput === "off"}
                      disabled={running()}
                      onPress={() => set("replaceInput", "off")}
                    />
                    <Chip
                      label="recycle"
                      selected={settings().replaceInput === "recycle"}
                      disabled={running()}
                      onPress={() => set("replaceInput", "recycle")}
                    />
                    <Chip
                      label="delete"
                      selected={settings().replaceInput === "delete"}
                      disabled={running()}
                      onPress={() => set("replaceInput", "delete")}
                    />
                  </Field>
                  <If when={settings().replaceInput !== "off"}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                      <Icon icon={Trash} size={11} class="text-[#f87171]" />
                      <Text style={{ fontFamily: mono, fontSize: 10, color: C.bad }}>
                        source files are removed after a successful conversion
                      </Text>
                    </View>
                  </If>
                </Group>
              </View>
            </If>
          </View>
        </Scroll>
      </View>
    </Window>
  );
}

function PathRow(props: {
  icon: string;
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  testID?: string;
  onPick: (path: string) => void;
}) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={() => void Picker.folder().then((path) => path && props.onPick(path))}
      hoverStyle={{ borderColor: "#3a3a42", backgroundColor: C.raised }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        height: 34,
        paddingHorizontal: 9,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: C.line,
        backgroundColor: C.panel,
        opacity: props.disabled ? 0.5 : 1,
        cursor: props.disabled ? "default" : "pointer",
      }}
    >
      <Icon icon={props.icon} size={13} class="text-[#85858f]" />
      <View style={{ flex: 1, overflow: "hidden" }}>
        <ValueInput
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          disabled={props.disabled}
          onChange={(v) => props.onPick(v)}
        />
      </View>
      <Icon icon={ChevronRight} size={12} class="text-[#4a4a52]" />
    </View>
  );
}

function Chip(props: {
  label: string;
  testID?: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <View
      role="button"
      disabled={props.disabled}
      onPress={props.onPress}
      hoverStyle={{ backgroundColor: props.selected ? C.accent : C.raised }}
      activeStyle={{ backgroundColor: props.selected ? "#4a8ae8" : "#22222a" }}
      style={{
        paddingHorizontal: 9,
        height: 24,
        justifyContent: "center",
        borderRadius: 5,
        borderWidth: 1,
        borderColor: props.selected ? C.accent : C.line,
        backgroundColor: props.selected ? C.accent : C.panel,
        opacity: props.disabled ? 0.4 : 1,
        cursor: props.disabled ? "default" : "pointer",
      }}
    >
      <Text
        style={{
          fontFamily: mono,
          fontSize: 11,
          fontWeight: props.selected ? "600" : "400",
          color: props.selected ? "#ffffff" : C.text,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

function Toggle(props: {
  label: string;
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
      onPress={() => props.onChange(!props.checked)}
      hoverStyle={{ backgroundColor: C.raised }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: 26,
        paddingHorizontal: 6,
        marginHorizontal: -6,
        borderRadius: 4,
        opacity: props.disabled ? 0.45 : 1,
        cursor: props.disabled ? "default" : "pointer",
      }}
    >
      <Text style={{ fontFamily: mono, fontSize: 11, color: props.checked ? C.text : C.muted, flex: 1 }}>
        {props.label}
      </Text>
      <View
        style={{
          width: 26,
          height: 15,
          borderRadius: 8,
          padding: 2,
          backgroundColor: props.checked ? C.accent : "#2c2c33",
          flexDirection: "row",
          justifyContent: props.checked ? "flex-end" : "flex-start",
        }}
      >
        <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: "#ffffff" }} />
      </View>
    </View>
  );
}

function SmallInput(props: {
  testID?: string;
  value: string;
  placeholder?: string;
  suffix?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
      <View style={{ flex: 1 }}>
        <ValueInput
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          disabled={props.disabled}
          onChange={props.onChange}
        />
      </View>
      <If when={!!props.suffix}>
        <Text style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>{props.suffix}</Text>
      </If>
    </View>
  );
}

function ValueInput(props: {
  testID?: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      testID={props.testID}
      value={props.value}
      placeholder={props.placeholder}
      readonly={!!props.disabled}
      autoCorrect={false}
      autoCapitalize="none"
      onChange={({ value }) => props.onChange(value)}
      style={{
        fontFamily: mono,
        fontSize: 11,
        color: C.text,
        height: 20,
        backgroundColor: "transparent",
        opacity: props.disabled ? 0.5 : 1,
      }}
    />
  );
}

function IconAction(props: { icon: string; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      hoverStyle={{ backgroundColor: C.raised, borderColor: "#3a3a42" }}
      style={{
        width: 34,
        height: 34,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        borderWidth: 1,
        borderColor: C.line,
        backgroundColor: C.panel,
        opacity: props.disabled ? 0.4 : 1,
        cursor: props.disabled ? "default" : "pointer",
      }}
    >
      <Icon icon={props.icon} size={14} class="text-[#ecedf0]" />
    </View>
  );
}

function Group(props: { title: string; children: JSX.Element }) {
  return (
    <View style={{ gap: 3 }}>
      <Text style={{ fontFamily: mono, fontSize: 10, letterSpacing: 0.8, color: C.muted, paddingBottom: 1 }}>
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

function Field(props: { label: string; children: JSX.Element }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 26 }}>
      <Text style={{ fontFamily: mono, fontSize: 11, color: C.muted, width: 88 }}>{props.label}</Text>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4 }}>{props.children}</View>
    </View>
  );
}

function LogRow(props: { line: string }) {
  const at = props.line.lastIndexOf(": saved ");
  const path = at >= 0 ? props.line.slice(0, at) : props.line;
  const tail = at >= 0 ? props.line.slice(at + 2) : "";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 10,
        height: 20,
        borderTopWidth: 1,
        borderColor: "#1a1a1e",
      }}
    >
      <Text style={{ fontFamily: mono, fontSize: 10, color: C.muted, flex: 1 }}>{shortPath(path)}</Text>
      <Text style={{ fontFamily: mono, fontSize: 10, color: C.good, fontVariant: ["tabular-nums"] }}>{tail}</Text>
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
