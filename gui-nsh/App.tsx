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
  const started = signal(false);

  let poller: ReturnType<typeof setInterval> | undefined;

  function stopPolling() {
    if (poller !== undefined) clearInterval(poller);
    poller = undefined;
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
    started.set(true);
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
                value={input()}
                placeholder="Choose a folder of images"
                disabled={running()}
                onPick={(path) => input.set(path)}
              />
              <Folder
                label="Output folder"
                testID="output-folder"
                value={output()}
                placeholder={input() ? `${input()}/webp_output` : "Alongside the source, in webp_output"}
                disabled={running()}
                onPick={(path) => output.set(path)}
              />
            </View>

            <View class="gap-2 rounded-(--radius) border border-border bg-card p-4">
              <Text class="text-sm text-muted-foreground">Quality</Text>
              <View class="flex-row flex-wrap gap-2">
                {QUALITY_PRESETS.map((preset) => (
                  <Choice
                    label={`${preset.label} · ${preset.quality}`}
                    selected={quality() === preset.quality && !lossless()}
                    disabled={running() || lossless()}
                    onPress={() => quality.set(preset.quality)}
                  />
                ))}
                <Choice
                  label="Lossless"
                  selected={lossless()}
                  disabled={running()}
                  onPress={() => lossless.update((v) => !v)}
                />
              </View>
            </View>

            <View class="flex-row items-center gap-3">
              <View
                role="button"
                classList={{
                  "rounded-(--radius) bg-primary px-5 py-2.5 active:opacity-90": !running(),
                  "rounded-(--radius) bg-muted px-5 py-2.5": running(),
                  "opacity-50": !input(),
                }}
                disabled={!input() || running()}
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
                  <Text class="text-xs text-muted-foreground">
                    {countsLine(progress())}
                  </Text>
                  <Text class="text-xs text-muted-foreground">{percent(progress())}%</Text>
                </View>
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

function Choice(props: { label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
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
