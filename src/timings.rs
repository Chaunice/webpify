use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy)]
pub enum Phase {
    Decode,
    Encode,
    Write,
}

static DECODE_NS: AtomicU64 = AtomicU64::new(0);
static ENCODE_NS: AtomicU64 = AtomicU64::new(0);
static WRITE_NS: AtomicU64 = AtomicU64::new(0);

fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var_os("WEBPIFY_TIMINGS").is_some_and(|v| v != "0"))
}

pub fn record(phase: Phase, elapsed: Duration) {
    if !enabled() {
        return;
    }
    let counter = match phase {
        Phase::Decode => &DECODE_NS,
        Phase::Encode => &ENCODE_NS,
        Phase::Write => &WRITE_NS,
    };
    counter.fetch_add(elapsed.as_nanos() as u64, Ordering::Relaxed);
}

pub fn report(files: u64, wall: Duration) -> Option<String> {
    let samples = [
        ("decode", DECODE_NS.swap(0, Ordering::Relaxed)),
        ("encode", ENCODE_NS.swap(0, Ordering::Relaxed)),
        ("write", WRITE_NS.swap(0, Ordering::Relaxed)),
    ];
    let measured: u64 = samples.iter().map(|(_, ns)| ns).sum();
    if measured == 0 || files == 0 {
        return None;
    }

    let wall_ns = wall.as_nanos().max(1) as u64;
    let per_file = |ns: u64| Duration::from_nanos(ns / files);
    let mut out = format!(
        "timings: {files} files, wall {}, phases {} ({:.1}x wall)\n",
        human(Duration::from_nanos(wall_ns)),
        human(Duration::from_nanos(measured)),
        measured as f64 / wall_ns as f64,
    );
    for (name, ns) in samples {
        out += &format!(
            "  {name:<7} {:>10}  {:>5.1}%  {}/file\n",
            human(Duration::from_nanos(ns)),
            ns as f64 * 100.0 / measured as f64,
            human(per_file(ns)),
        );
    }
    Some(out)
}

fn human(d: Duration) -> String {
    if d.as_secs() >= 1 {
        format!("{:.2}s", d.as_secs_f64())
    } else {
        format!("{:.0}ms", d.as_secs_f64() * 1000.0)
    }
}

pub fn start() -> Instant {
    Instant::now()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode_dominates_the_shares_and_a_second_report_starts_clean() {
        DECODE_NS.store(100, Ordering::Relaxed);
        ENCODE_NS.store(300, Ordering::Relaxed);
        WRITE_NS.store(0, Ordering::Relaxed);

        let text = report(2, Duration::from_millis(1)).expect("samples were recorded");
        assert!(text.contains("decode"), "missing decode line: {text}");
        assert!(text.contains("75.0%"), "encode should own 3/4: {text}");

        DECODE_NS.store(5, Ordering::Relaxed);
        assert!(
            !report(1, Duration::from_millis(1))
                .expect("new samples")
                .contains("75.0%"),
            "the second report must not include the first run's samples"
        );
    }

    #[test]
    fn nothing_recorded_reports_nothing() {
        DECODE_NS.store(0, Ordering::Relaxed);
        ENCODE_NS.store(0, Ordering::Relaxed);
        WRITE_NS.store(0, Ordering::Relaxed);
        assert!(report(3, Duration::from_secs(1)).is_none());
    }
}
