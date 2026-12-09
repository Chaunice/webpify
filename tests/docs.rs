use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

const ROOT: &str = env!("CARGO_MANIFEST_DIR");

fn read(relative: &str) -> String {
    let path = Path::new(ROOT).join(relative);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn between<'a>(text: &'a str, start: &str) -> &'a str {
    let rest = text
        .split_once(start)
        .unwrap_or_else(|| panic!("no `{start}` heading"))
        .1;
    let body = rest
        .split_once("```")
        .unwrap_or_else(|| panic!("no fence after `{start}`"))
        .1;
    body.split_once("```").map(|(b, _)| b).unwrap_or(body)
}

fn fenced<'a>(text: &'a str, lang: &str) -> &'a str {
    let open = format!("```{lang}\n");
    let rest = text
        .split_once(&open)
        .unwrap_or_else(|| panic!("no ```{lang} block"))
        .1;
    rest.split_once("```").map(|(b, _)| b).unwrap_or(rest)
}

fn flags(text: &str) -> BTreeSet<String> {
    text.split(|c: char| c.is_whitespace() || c == ',' || c == '`')
        .filter_map(|word| {
            let word = word.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-');
            word.strip_prefix("--")
                .filter(|name| name.len() > 1 && name.starts_with(|c: char| c.is_ascii_lowercase()))
                .map(str::to_owned)
        })
        .collect()
}

#[test]
fn readme_lists_exactly_the_flags_the_binary_accepts() {
    let documented = flags(between(&read("README.md"), "### Options"));
    let accepted: BTreeSet<String> = flags(&String::from_utf8_lossy(
        &std::process::Command::new(env!("CARGO_BIN_EXE_webpify"))
            .arg("--help")
            .output()
            .expect("the built binary runs")
            .stdout,
    ));

    assert!(!accepted.is_empty(), "--help named no flags");
    let missing: Vec<_> = accepted.difference(&documented).collect();
    assert!(
        missing.is_empty(),
        "the binary accepts flags the README does not document: {missing:?}"
    );
    let stale: Vec<_> = documented.difference(&accepted).collect();
    assert!(
        stale.is_empty(),
        "the README documents flags the binary does not accept: {stale:?}"
    );
}

#[test]
fn every_path_in_the_gui_file_map_exists() {
    let gui = Path::new(ROOT).join("gui-nsh");
    let readme = read("gui-nsh/README.md");
    let map = fenced(&readme, "text");
    let mut checked = 0;

    let candidates = map.lines().filter_map(|line| {
        let token = line.split_whitespace().next()?;
        let token = token.trim_end_matches(|c: char| ",.;:()".contains(c));
        let looks_like_path = token.contains('/') || token.contains('.');
        looks_like_path.then_some(token)
    });

    for token in candidates {
        if token == "/" || token.is_empty() {
            continue;
        }
        checked += 1;
        let path: PathBuf = gui.join(token);
        assert!(
            path.exists(),
            "gui-nsh/README.md points at `{token}`, which does not exist ({})",
            path.display()
        );
    }

    assert!(checked >= 3, "the file map parsed only {checked} paths");
}
