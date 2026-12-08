import { mount, signal, Text, View, Scroll } from "nsh";
import { Window } from "nsh/desktop";
import { Input } from "nsh/base";
import { Convert, Picker, Progress } from "webpify-native";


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
  const input = signal("");
  const output = signal("");
  const quality = signal(80);
  const lossless = signal(false);
  const running = signal(false);
  const progress = signal<Progress>(empty);

  let poller: ReturnType<typeof setInterval> | undefined;

  function stopPolling() {
    if (poller !== undefined) clearInterval(poller);
    poller = undefined;
  }

  function watch() {
    stopPolling();
    running.set(true);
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

  async function start() {
    if (!input() || running()) return;
    const refused = await Convert.start(
      input(),
      output() || input() + "/webp_output",
      quality(),
      lossless(),
    );
    if (refused) {
      progress.set({ ...empty, error: refused, done: 1 });
      return;
    }
    watch();
  }

  return (
    <Window id="main">
      <View style={{ flex: 1, padding: 20, gap: 14 }}>
        <Text style={{ fontSize: 19, fontWeight: "600" }}>Webpify</Text>

        <Folder
          label="From"
          testID="input-folder"
          value={input()}
          disabled={running()}
          pick={(path) => input.set(path)}
        />
        <Folder
          label="To"
          testID="output-folder"
          value={output()}
          placeholder={input() ? input() + "/webp_output" : "Same folder, in webp_output"}
          disabled={running()}
          pick={(path) => output.set(path)}
        />

        <Text style={{ fontSize: 12, opacity: 0.6 }}>Quality</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {QUALITY_PRESETS.map((preset) => (
            <Chip
              label={`${preset.label} · ${preset.quality}`}
              selected={quality() === preset.quality && !lossless()}
              disabled={running() || lossless()}
              onPress={() => quality.set(preset.quality)}
            />
          ))}
          <Chip
            label="Lossless"
            selected={lossless()}
            disabled={running()}
            onPress={() => lossless.update((v) => !v)}
          />
        </View>

        <View style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingTop: 4 }}>
          <Chip
            label={running() ? "Converting…" : "Start"}
            selected={!running()}
            disabled={!input() || running()}
            onPress={() => void start()}
          />
          {running() ? (
            <View
              role="button"
              hitSlop={8}
              style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, backgroundColor: "#3f3f46" }}
              onPress={() => {
                Convert.cancel();
                running.set(false);
                stopPolling();
              }}
            >
              <Text style={{ fontSize: 13, color: "#fafafa" }}>Stop</Text>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 12, opacity: 0.6 }}>{statusLine(progress())}</Text>
        </View>

        <If when={progress().error}>
          <Text style={{ fontSize: 13, color: "#f87171" }}>{progress().error}</Text>
        </If>

        <If when={progress().total > 0}>
          <Bar percent={percent(progress())} />
        </If>

        <If when={progress().log.length > 0}>
          <Text style={{ fontSize: 12, opacity: 0.6 }}>Log</Text>
          <Scroll style={{ flex: 1, minHeight: 120, padding: 8, borderRadius: 6, backgroundColor: "#18181b" }}>
            <View style={{ gap: 2 }}>
              {progress().log.map((line) => (
                <Text style={{ fontSize: 11, fontFamily: "monospace", color: "#d4d4d8" }}>{line}</Text>
              ))}
            </View>
          </Scroll>
        </If>
        <If when={progress().log.length === 0}>
          <View style={{ flex: 1 }} />
        </If>
      </View>
    </Window>
  );
}

function statusLine(p: Progress): string {
  if (p.error) return "failed";
  if (p.done >= 1) return p.summary || "done";
  if (p.total === 0) return "";
  return `${p.processed} / ${p.total}${p.failed ? ` · ${p.failed} failed` : ""}`;
}

function Folder(props: {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  testID?: string;
  pick: (path: string) => void;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 12, opacity: 0.6 }}>{props.label}</Text>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Input
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder || "Choose a folder…"}
          readonly={!!props.disabled}
          autoCorrect={false}
          autoCapitalize="none"
          onChange={({ value }) => props.pick(value)}
          style={{
            flex: 1,
            fontSize: 13,
            fontFamily: "monospace",
            padding: 9,
            borderRadius: 6,
            backgroundColor: "#18181b",
            opacity: props.disabled ? 0.5 : 1,
          }}
        />
        <View
          role="button"
          disabled={props.disabled}
          hitSlop={8}
          style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, backgroundColor: "#27272a", opacity: props.disabled ? 0.5 : 1 }}
          onPress={() => void Picker.folder().then((path) => path && props.pick(path))}
        >
          <Text style={{ fontSize: 13, color: "#e4e4e7" }}>Browse…</Text>
        </View>
      </View>
    </View>
  );
}

function Chip(props: { label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      disabled={props.disabled}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 6,
        backgroundColor: props.selected ? "#2563eb" : "#27272a",
        opacity: props.disabled ? 0.45 : 1,
      }}
      onPress={props.onPress}
    >
      <Text style={{ fontSize: 13, color: props.selected ? "#ffffff" : "#e4e4e7" }}>{props.label}</Text>
    </View>
  );
}

function Bar(props: { percent: number }) {
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: "#27272a", overflow: "hidden" }}>
      <View style={{ height: 6, width: `${props.percent}%`, backgroundColor: "#2563eb" }} />
    </View>
  );
}

mount(App);
