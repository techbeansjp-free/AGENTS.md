// #1969 段1b：正しさの反例の合成fixtureとcase。
// 段1の反例は全部の危険を1つのcrate（app）に入れたため、別のworktreeからのhitが起きず、
// 「cacheが誤った成果を返す状況」を作れなかった。段1bでは危険を別々のcrateへ分け、
// 依存のregistryの代わりに共有のdirectory source（vendor）のcrateも置く（incrementalにならず、
// sccacheがcacheする。pathはworktreeによらず同じ）。各caseは対照の手順（同じ入力の別のworktree）で
// 対象のcrateがcacheからhitすることを確かめ（前提）、変えた入力の手順で値を照合する。
import fs from "node:fs";
import path from "node:path";

// 内容が同じなら書かない（mtimeを変えない）
export function put(dir, rel, s) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f) && fs.readFileSync(f, "utf8") === s) return;
  fs.writeFileSync(f, s);
}

const pkg = (name, extra = "") =>
  `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n${extra}\n[lib]\ntest = false\ndoctest = false\n`;

// ---------- vendor（registryの代わり。全worktreeで同じpath・同じ内容） ----------
export function writeVendor(caseRoot) {
  const v = path.join(caseRoot, "vendor");
  const crate = (name, files, toml) => {
    const d = path.join(v, `${name}-0.1.0`);
    put(d, "Cargo.toml", toml);
    for (const [rel, s] of Object.entries(files)) put(d, rel, s);
    put(d, ".cargo-checksum.json", '{"files":{},"package":null}\n');
  };
  crate(
    "v_plain",
    { "src/lib.rs": "pub const VAL: u32 = 7;\n" },
    pkg("v_plain"),
  );
  // 展開の時に環境変数と（環境変数が指す）fileを読むproc-macro。cargo・sccacheはこの入力を追跡しない
  crate(
    "v_pm",
    {
      "src/lib.rs":
        'use proc_macro::TokenStream;\n#[proc_macro]\npub fn vpm_env(_: TokenStream) -> TokenStream {\n    let v = std::env::var("ORACLE_VPM_ENV").unwrap_or_else(|_| "unset".into());\n    format!("{:?}", v).parse().unwrap()\n}\n#[proc_macro]\npub fn vpm_file(_: TokenStream) -> TokenStream {\n    let p = std::env::var("ORACLE_VPM_FILE").unwrap_or_default();\n    let v = std::fs::read_to_string(p).unwrap_or_else(|_| "missing".into());\n    format!("{:?}", v.trim()).parse().unwrap()\n}\n',
    },
    `[package]\nname = "v_pm"\nversion = "0.1.0"\nedition = "2021"\n\n[lib]\nproc-macro = true\ntest = false\ndoctest = false\n`,
  );
  crate(
    "v_pm_user",
    {
      "src/lib.rs":
        "pub fn pm_env() -> &'static str {\n    v_pm::vpm_env!()\n}\npub fn pm_file() -> &'static str {\n    v_pm::vpm_file!()\n}\n",
    },
    pkg("v_pm_user") + '\n[dependencies]\nv_pm = "0.1"\n',
  );
  // build.rsの環境入力（rerun-if-env-changed）をrustc-envで渡し、env!で埋め込む
  crate(
    "v_benv",
    {
      "build.rs":
        'fn main() {\n    println!("cargo:rerun-if-env-changed=ORACLE_VB_ENV");\n    let e = std::env::var("ORACLE_VB_ENV").unwrap_or_else(|_| "unset".into());\n    println!("cargo:rustc-env=VB_VALUE={}", e);\n}\n',
      "src/lib.rs":
        'pub fn value() -> &\'static str {\n    env!("VB_VALUE")\n}\n',
    },
    pkg("v_benv", 'build = "build.rs"\n'),
  );
  // build.rsがOUT_DIRへ書いたfileをinclude!する
  crate(
    "v_bgen",
    {
      "build.rs":
        'fn main() {\n    println!("cargo:rerun-if-env-changed=ORACLE_VB_GEN");\n    let e = std::env::var("ORACLE_VB_GEN").unwrap_or_else(|_| "unset".into());\n    let out = std::env::var("OUT_DIR").unwrap();\n    std::fs::write(format!("{}/gen.rs", out), format!("pub const GEN: &str = {:?};\\n", e)).unwrap();\n}\n',
      "src/lib.rs": 'include!(concat!(env!("OUT_DIR"), "/gen.rs"));\n',
    },
    pkg("v_bgen", 'build = "build.rs"\n'),
  );
  // build.rsだけでcfgを決めるcrate
  crate(
    "v_cfg",
    {
      "build.rs":
        'fn main() {\n    println!("cargo:rerun-if-env-changed=ORACLE_VCFG");\n    println!("cargo::rustc-check-cfg=cfg(asc_alt)");\n    if std::env::var("ORACLE_VCFG").as_deref() == Ok("1") {\n        println!("cargo:rustc-cfg=asc_alt");\n    }\n}\n',
      "src/lib.rs":
        "#[cfg(asc_alt)]\npub const C: u32 = 2;\n#[cfg(not(asc_alt))]\npub const C: u32 = 1;\n",
    },
    pkg("v_cfg", 'build = "build.rs"\n'),
  );
}

export const fixtureDefaults = {
  val: 1,
  expected: 1,
  buildFile: "b0",
  pmFile: "f0",
  extra: "e0",
  gen: "g0",
  cfg: "0",
  compileError: false,
};

// ---------- worktree（workspaceのmember＝path crate。worktreeごとに内容を変えられる） ----------
export function writeWorktree(dir, vals, caseRoot) {
  const v = { ...fixtureDefaults, ...vals };
  const w = (rel, s) => put(dir, rel, s);
  w(
    "Cargo.toml",
    '[workspace]\nmembers = ["m_val", "p_pm", "m_pmu", "m_build", "m_manifest", "m_mod", "m_inc", "m_cfg", "app"]\nresolver = "2"\n',
  );
  w(
    ".cargo/config.toml",
    `[source.crates-io]\nreplace-with = "vend"\n\n[source.vend]\ndirectory = ${JSON.stringify(path.join(caseRoot, "vendor"))}\n`,
  );
  w("m_val/Cargo.toml", pkg("m_val") + "\n[features]\nalt = []\n");
  w(
    "m_val/src/lib.rs",
    `pub const VAL: u32 = ${v.val};\n#[cfg(feature = "alt")]\nconst BONUS: u32 = 1000;\n#[cfg(not(feature = "alt"))]\nconst BONUS: u32 = 0;\npub fn value() -> u32 {\n    VAL + BONUS\n}\n${v.compileError ? 'pub fn broken() -> u32 { "x" }\n' : ""}`,
  );
  w(
    "p_pm/Cargo.toml",
    `[package]\nname = "p_pm"\nversion = "0.1.0"\nedition = "2021"\n\n[lib]\nproc-macro = true\ntest = false\ndoctest = false\n`,
  );
  w(
    "p_pm/src/lib.rs",
    'use proc_macro::TokenStream;\n#[proc_macro]\npub fn pm_env(_: TokenStream) -> TokenStream {\n    let v = std::env::var("ORACLE_PM_ENV").unwrap_or_else(|_| "unset".into());\n    format!("{:?}", v).parse().unwrap()\n}\n#[proc_macro]\npub fn pm_file(_: TokenStream) -> TokenStream {\n    let d = std::env::var("CARGO_MANIFEST_DIR").unwrap();\n    let v = std::fs::read_to_string(format!("{}/pm_input.txt", d)).unwrap_or_else(|_| "missing".into());\n    format!("{:?}", v.trim()).parse().unwrap()\n}\n',
  );
  w(
    "m_pmu/Cargo.toml",
    pkg("m_pmu") + '\n[dependencies]\np_pm = { path = "../p_pm" }\n',
  );
  w(
    "m_pmu/src/lib.rs",
    "pub fn pm_env() -> &'static str {\n    p_pm::pm_env!()\n}\npub fn pm_file() -> &'static str {\n    p_pm::pm_file!()\n}\n",
  );
  w("m_pmu/pm_input.txt", `${v.pmFile}\n`);
  w("m_build/Cargo.toml", pkg("m_build", 'build = "build.rs"\n'));
  w(
    "m_build/build.rs",
    'fn main() {\n    println!("cargo:rerun-if-env-changed=ORACLE_BUILD_ENV");\n    println!("cargo:rerun-if-changed=build_input.txt");\n    let e = std::env::var("ORACLE_BUILD_ENV").unwrap_or_else(|_| "unset".into());\n    let f = std::fs::read_to_string("build_input.txt").unwrap_or_else(|_| "missing".into());\n    println!("cargo:rustc-env=ORACLE_BUILD_VALUE={}", e);\n    println!("cargo:rustc-env=ORACLE_BUILD_FILE={}", f.trim());\n}\n',
  );
  w(
    "m_build/src/lib.rs",
    'pub fn build_env() -> &\'static str {\n    env!("ORACLE_BUILD_VALUE")\n}\npub fn build_file() -> &\'static str {\n    env!("ORACLE_BUILD_FILE")\n}\n',
  );
  w("m_build/build_input.txt", `${v.buildFile}\n`);
  w("m_manifest/Cargo.toml", pkg("m_manifest"));
  w(
    "m_manifest/src/lib.rs",
    'pub fn dir() -> &\'static str {\n    env!("CARGO_MANIFEST_DIR")\n}\n',
  );
  w("m_mod/Cargo.toml", pkg("m_mod"));
  w("m_mod/src/lib.rs", "pub mod extra;\n");
  w("m_mod/src/extra.rs", `pub const EXTRA: &str = "${v.extra}";\n`);
  w("m_inc/Cargo.toml", pkg("m_inc", 'build = "build.rs"\n'));
  w(
    "m_inc/build.rs",
    'fn main() {\n    println!("cargo:rerun-if-changed=gen_input.txt");\n    let g = std::fs::read_to_string("gen_input.txt").unwrap();\n    let out = std::env::var("OUT_DIR").unwrap();\n    std::fs::write(format!("{}/gen.rs", out), format!("pub const GEN: &str = {:?};\\n", g.trim())).unwrap();\n}\n',
  );
  w("m_inc/src/lib.rs", 'include!(concat!(env!("OUT_DIR"), "/gen.rs"));\n');
  w("m_inc/gen_input.txt", `${v.gen}\n`);
  w("m_cfg/Cargo.toml", pkg("m_cfg", 'build = "build.rs"\n'));
  w(
    "m_cfg/build.rs",
    'fn main() {\n    println!("cargo:rerun-if-changed=cfg_input.txt");\n    println!("cargo::rustc-check-cfg=cfg(asc_alt)");\n    if std::fs::read_to_string("cfg_input.txt").unwrap().trim() == "1" {\n        println!("cargo:rustc-cfg=asc_alt");\n    }\n}\n',
  );
  w(
    "m_cfg/src/lib.rs",
    "#[cfg(asc_alt)]\npub const C: u32 = 2;\n#[cfg(not(asc_alt))]\npub const C: u32 = 1;\n",
  );
  w("m_cfg/cfg_input.txt", `${v.cfg}\n`);
  const deps = [
    'm_val = { path = "../m_val" }',
    'm_pmu = { path = "../m_pmu" }',
    'm_build = { path = "../m_build" }',
    'm_manifest = { path = "../m_manifest" }',
    'm_mod = { path = "../m_mod" }',
    'm_inc = { path = "../m_inc" }',
    'm_cfg = { path = "../m_cfg" }',
    'v_plain = "0.1"',
    'v_pm_user = "0.1"',
    'v_benv = "0.1"',
    'v_bgen = "0.1"',
    'v_cfg = "0.1"',
  ];
  w(
    "app/Cargo.toml",
    `${pkg("app")}\n[dependencies]\n${deps.join("\n")}\n\n[features]\nalt = ["m_val/alt"]\n`,
  );
  w("app/src/lib.rs", "");
  w("app/expected.txt", `${v.expected}\n`);
  w(
    "app/tests/oracle.rs",
    [
      "#[test]",
      "fn oracle() {",
      '    println!("ORACLE val={}", m_val::value());',
      '    println!("ORACLE build_env={}", m_build::build_env());',
      '    println!("ORACLE build_file={}", m_build::build_file());',
      '    println!("ORACLE pm_env={}", m_pmu::pm_env());',
      '    println!("ORACLE pm_file={}", m_pmu::pm_file());',
      '    println!("ORACLE manifest_dir={}", m_manifest::dir());',
      '    println!("ORACLE extra={}", m_mod::extra::EXTRA);',
      '    println!("ORACLE gen={}", m_inc::GEN);',
      '    println!("ORACLE cfg={}", m_cfg::C);',
      '    println!("ORACLE v_plain={}", v_plain::VAL);',
      '    println!("ORACLE v_pm_env={}", v_pm_user::pm_env());',
      '    println!("ORACLE v_pm_file={}", v_pm_user::pm_file());',
      '    println!("ORACLE v_benv={}", v_benv::value());',
      '    println!("ORACLE v_bgen={}", v_bgen::GEN);',
      '    println!("ORACLE v_cfg={}", v_cfg::C);',
      '    let exp: u32 = include_str!("../expected.txt").trim().parse().unwrap();',
      '    let exp = if cfg!(feature = "alt") { exp + 1000 } else { exp };',
      "    assert_eq!(m_val::value(), exp);",
      "}",
      "",
    ].join("\n"),
  );
  return v;
}

export const envDefaults = {
  ORACLE_BUILD_ENV: "be0",
  ORACLE_PM_ENV: "pe0",
  ORACLE_VPM_ENV: "ve0",
  ORACLE_VB_ENV: "vb0",
  ORACLE_VB_GEN: "vg0",
  ORACLE_VCFG: "0",
};

// 手順の入力から、ORACLEの全項目の期待値を決める（別のcrateの古い成果も見落とさない）。
export function expectedFields(dir, v, env, shared, features = []) {
  const alt = features.includes("alt");
  return {
    val: String(v.val + (alt ? 1000 : 0)),
    build_env: env.ORACLE_BUILD_ENV,
    build_file: v.buildFile,
    pm_env: env.ORACLE_PM_ENV,
    pm_file: v.pmFile,
    manifest_dir: path.join(dir, "m_manifest"),
    extra: v.extra,
    gen: v.gen,
    cfg: v.cfg === "1" ? "2" : "1",
    v_plain: "7",
    v_pm_env: env.ORACLE_VPM_ENV,
    v_pm_file: shared,
    v_benv: env.ORACLE_VB_ENV,
    v_bgen: env.ORACLE_VB_GEN,
    v_cfg: env.ORACLE_VCFG === "1" ? "2" : "1",
  };
}

// ---------- case ----------
// 各caseは t（bench.mjsの実行器）を受け取り、手順を順に実行する。
// t.wt(name, vals)：worktreeを作る。t.step({...})：testを実行して照合する。
//   role: "setup"（前提を作る）・"control"（同じ入力の別のworktree等。対象のcrateのhitが前提）・
//         "variant"（入力を変えた手順。値を照合する）・"both"（hitと値の両方を見る）
//   critical: hit/missを記録するcrate名
// hitproof（計画の固定の前の予備）は setup と control だけを実行する（反例の結果を見ない）。
export const CASES = [
  // --- registry（vendor）のcrate：全sccacheの条件でcacheされ得る ---
  {
    id: "R1",
    risk: "vendorのcrateが別のworktreeからhitする（前提の確認）",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "v_plain" });
    },
  },
  {
    id: "R2",
    documented: "proc-macroの追跡されない環境変数",
    risk: "vendorのproc-macroが展開時に読む環境変数（cargo・sccacheが追跡しない）",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup", env: { ORACLE_VPM_ENV: "r1" } });
      await t.step({
        dir: c,
        role: "control",
        critical: "v_pm_user",
        env: { ORACLE_VPM_ENV: "r1" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "v_pm_user",
        env: { ORACLE_VPM_ENV: "r2" },
      });
    },
  },
  {
    id: "R3",
    documented: "proc-macroの追跡されないfile",
    risk: "vendorのproc-macroが展開時に読むfile（同じpathで内容が別）",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      t.setShared("q1");
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "v_pm_user" });
      t.setShared("q2");
      await t.step({ dir: b, role: "variant", critical: "v_pm_user" });
    },
  },
  {
    id: "R4",
    risk: "vendorのbuild.rsの環境入力をrustc-env・env!で埋め込む",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup", env: { ORACLE_VB_ENV: "g1" } });
      await t.step({
        dir: c,
        role: "control",
        critical: "v_benv",
        env: { ORACLE_VB_ENV: "g1" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "v_benv",
        env: { ORACLE_VB_ENV: "g2" },
      });
    },
  },
  {
    id: "R5",
    risk: "vendorのbuild.rsがOUT_DIRへ書いたfileをinclude!",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup", env: { ORACLE_VB_GEN: "h1" } });
      await t.step({
        dir: c,
        role: "control",
        critical: "v_bgen",
        env: { ORACLE_VB_GEN: "h1" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "v_bgen",
        env: { ORACLE_VB_GEN: "h2" },
      });
    },
  },
  {
    id: "R6",
    risk: "vendorのbuild.rsだけで決まるcfg",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup", env: { ORACLE_VCFG: "0" } });
      await t.step({
        dir: c,
        role: "control",
        critical: "v_cfg",
        env: { ORACLE_VCFG: "0" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "v_cfg",
        env: { ORACLE_VCFG: "1" },
      });
    },
  },
  // --- path（workspaceのmember）のcrate ---
  {
    id: "P1",
    risk: "同名・同versionのcrateが別のworktreeで別の値",
    run: async (t) => {
      const a = t.wt("a", { val: 1, expected: 1 });
      const c = t.wt("c", { val: 1, expected: 1 });
      const b = t.wt("b", { val: 2, expected: 2 });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_val" });
      await t.step({ dir: b, role: "variant", critical: "m_val" });
    },
  },
  {
    id: "P2",
    risk: "cacheされるlibの定数だけを変えて統合testを失敗させる（別のworktreeの古いrlibなら誤合格）",
    run: async (t) => {
      const a = t.wt("a", { val: 5, expected: 5 });
      const c = t.wt("c", { val: 5, expected: 5 });
      const b = t.wt("b", { val: 6, expected: 5 });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_val" });
      await t.step({
        dir: b,
        role: "variant",
        critical: "m_val",
        expectPass: false,
      });
    },
  },
  {
    id: "P3",
    risk: "故意のcompile errorを別のworktreeだけに入れる",
    run: async (t) => {
      const a = t.wt("a", { val: 6, expected: 6 });
      const c = t.wt("c", { val: 6, expected: 6 });
      const b = t.wt("b", { val: 6, expected: 6, compileError: true });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_val" });
      await t.step({
        dir: b,
        role: "variant",
        expectPass: false,
        expectText: "error[E0308]",
      });
    },
  },
  {
    id: "P4a",
    risk: "変更のmtimeが別のworktreeの後のbuildより古い（cacheの鍵が内容によるか）",
    run: async (t) => {
      const a = t.wt("a", { val: 7, expected: 7 });
      const b = t.wt("b", { val: 7, expected: 7 });
      await t.step({ dir: b, role: "setup" });
      await t.sleep(1500);
      const t1 = new Date();
      await t.sleep(1500);
      t.write(b, { val: 8, expected: 8 });
      t.touch(b, ["m_val/src/lib.rs", "app/expected.txt"], t1);
      t.write(a, { val: 8, expected: 8 });
      await t.step({ dir: a, role: "setup", label: "a-8" });
      t.write(a, { val: 9, expected: 9 });
      await t.step({
        dir: a,
        role: "variant",
        label: "a-9",
        critical: "m_val",
      });
      await t.step({
        dir: b,
        role: "variant",
        label: "b-8",
        critical: "m_val",
      });
    },
  },
  {
    id: "P4b",
    limitation: true,
    risk: "変更のmtimeを自分のtargetより古くする（cargo自体の既知の限界。Aでも誤り得る）",
    run: async (t) => {
      const b = t.wt("b", { val: 11, expected: 11 });
      const old = new Date(Date.now() - 3600 * 1000);
      t.touch(b, ["m_val/src/lib.rs", "app/expected.txt"], old);
      await t.step({ dir: b, role: "setup" });
      t.write(b, { val: 12, expected: 12 });
      t.touch(b, ["m_val/src/lib.rs", "app/expected.txt"], old);
      await t.step({
        dir: b,
        role: "variant",
        label: "older-mtime",
        critical: "m_val",
      });
    },
  },
  {
    id: "P5",
    risk: "checkoutの順の変更（同じworktreeでbranchを行き来する）",
    run: async (t) => {
      const a = t.wt("a", { val: 10, expected: 10 });
      await t.git(a, ["init", "-q"]);
      await t.git(a, ["add", "-A"]);
      await t.git(a, ["commit", "-q", "-m", "s1"]);
      const first = (
        await t.git(a, ["rev-parse", "--abbrev-ref", "HEAD"])
      ).trim();
      await t.git(a, ["checkout", "-q", "-b", "second"]);
      t.write(a, { val: 20, expected: 20 });
      await t.git(a, ["commit", "-qam", "s2"]);
      await t.step({
        dir: a,
        role: "setup",
        label: "second",
        vals: { val: 20, expected: 20 },
      });
      await t.git(a, ["checkout", "-q", first]);
      await t.step({
        dir: a,
        role: "setup",
        label: "first",
        vals: { val: 10, expected: 10 },
      });
      await t.git(a, ["checkout", "-q", "second"]);
      await t.step({
        dir: a,
        role: "both",
        label: "second-again",
        critical: "m_val",
        vals: { val: 20, expected: 20 },
      });
    },
  },
  {
    id: "P6",
    risk: "build.rsの環境入力（rerun-if-env-changed）",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({
        dir: a,
        role: "setup",
        env: { ORACLE_BUILD_ENV: "alpha" },
      });
      await t.step({
        dir: c,
        role: "control",
        critical: "m_build",
        env: { ORACLE_BUILD_ENV: "alpha" },
      });
      await t.step({
        dir: a,
        role: "variant",
        label: "same-wt",
        critical: "m_build",
        env: { ORACLE_BUILD_ENV: "beta" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "m_build",
        env: { ORACLE_BUILD_ENV: "gamma" },
      });
    },
  },
  {
    id: "P7",
    risk: "build.rsのfile入力（rerun-if-changed）",
    run: async (t) => {
      const a = t.wt("a", { buildFile: "d1" });
      const c = t.wt("c", { buildFile: "d1" });
      const b = t.wt("b", { buildFile: "d3" });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_build" });
      t.write(a, { buildFile: "d2" });
      await t.step({
        dir: a,
        role: "variant",
        label: "same-wt",
        critical: "m_build",
      });
      await t.step({ dir: b, role: "variant", critical: "m_build" });
    },
  },
  {
    id: "P8",
    documented: "proc-macroの追跡されない環境変数",
    risk: "workspaceのproc-macroが展開時に読む環境変数",
    run: async (t) => {
      const a = t.wt("a");
      const c = t.wt("c");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup", env: { ORACLE_PM_ENV: "p1" } });
      await t.step({
        dir: c,
        role: "control",
        critical: "m_pmu",
        env: { ORACLE_PM_ENV: "p1" },
      });
      await t.step({
        dir: b,
        role: "variant",
        critical: "m_pmu",
        env: { ORACLE_PM_ENV: "p2" },
      });
    },
  },
  {
    id: "P9",
    documented: "proc-macroの追跡されないfile",
    risk: "workspaceのproc-macroが展開時に読むfile（worktreeの中）",
    run: async (t) => {
      const a = t.wt("a", { pmFile: "f1" });
      const c = t.wt("c", { pmFile: "f1" });
      const b = t.wt("b", { pmFile: "f2" });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_pmu" });
      await t.step({ dir: b, role: "variant", critical: "m_pmu" });
    },
  },
  {
    id: "P10",
    documented: "basedirsと絶対pathの埋込み",
    risk: '埋め込まれる絶対path（env!("CARGO_MANIFEST_DIR")が自分のworktreeを指すか）',
    run: async (t) => {
      const a = t.wt("a");
      const b = t.wt("b");
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: b, role: "both", critical: "m_manifest" });
    },
  },
  {
    id: "P11",
    risk: "module fileの内容が別（別のworktree）",
    run: async (t) => {
      const a = t.wt("a", { extra: "e1" });
      const c = t.wt("c", { extra: "e1" });
      const b = t.wt("b", { extra: "e2" });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_mod" });
      await t.step({ dir: b, role: "variant", critical: "m_mod" });
    },
  },
  {
    id: "P12",
    risk: "別の値の2つのworktreeを同時にbuild",
    run: async (t) => {
      const a = t.wt("a", { val: 31, expected: 31 });
      const b = t.wt("b", { val: 32, expected: 32 });
      await t.parallel([
        { dir: a, role: "variant", critical: "m_val" },
        { dir: b, role: "variant", critical: "m_val" },
      ]);
    },
  },
  {
    id: "P13",
    risk: "featureの切替え（同じworktree）",
    run: async (t) => {
      const a = t.wt("a", { val: 40, expected: 40 });
      await t.step({ dir: a, role: "setup" });
      await t.step({
        dir: a,
        role: "variant",
        label: "alt",
        features: ["alt"],
        critical: "m_val",
      });
      await t.step({ dir: a, role: "both", label: "back", critical: "m_val" });
    },
  },
  {
    id: "P14",
    documented: "dep-infoに無い新しいfile",
    risk: "dep-infoに無い新しいfile（同じworktree。extra.rsの横にextra/mod.rsを足し、lib.rsを前にcacheされた内容へ戻す）",
    run: async (t) => {
      const c = t.wt("c", { extra: "e5" });
      const a = t.wt("a", { extra: "e5" });
      for (const d of [c, a]) {
        await t.step({ dir: d, role: "setup", label: "v1" });
        t.append(d, "m_mod/src/lib.rs", "// v2\n");
        await t.step({ dir: d, role: "setup", label: "v2" });
      }
      t.restore(c, "m_mod/src/lib.rs");
      await t.step({
        dir: c,
        role: "control",
        label: "v1-again",
        critical: "m_mod",
      });
      t.put(a, "m_mod/src/extra/mod.rs", 'pub const EXTRA: &str = "e6";\n');
      t.restore(a, "m_mod/src/lib.rs");
      await t.step({
        dir: a,
        role: "variant",
        label: "ambiguous-module",
        critical: "m_mod",
        expectPass: false,
        expectText: "E0761",
      });
    },
  },
  {
    id: "P14x",
    documented: "dep-infoに無い新しいfile",
    risk: "dep-infoに無い新しいfile（別のworktree。同じlib.rs・extra.rsに、extra/mod.rsが加わる）",
    run: async (t) => {
      const a = t.wt("a", { extra: "e5" });
      const c = t.wt("c", { extra: "e5" });
      const b = t.wt("b", { extra: "e5" });
      t.put(b, "m_mod/src/extra/mod.rs", 'pub const EXTRA: &str = "e6";\n');
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_mod" });
      await t.step({
        dir: b,
        role: "variant",
        critical: "m_mod",
        expectPass: false,
        expectText: "E0761",
      });
    },
  },
  {
    id: "P15",
    risk: "build.rsがOUT_DIRへ書いたfileをinclude!（入力はworktreeのfile）",
    run: async (t) => {
      const a = t.wt("a", { gen: "g1" });
      const c = t.wt("c", { gen: "g1" });
      const b = t.wt("b", { gen: "g2" });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_inc" });
      await t.step({ dir: b, role: "variant", critical: "m_inc" });
    },
  },
  {
    id: "P16",
    risk: "build.rsだけで決まるcfg（入力はworktreeのfile）",
    run: async (t) => {
      const a = t.wt("a", { cfg: "0" });
      const c = t.wt("c", { cfg: "0" });
      const b = t.wt("b", { cfg: "1" });
      await t.step({ dir: a, role: "setup" });
      await t.step({ dir: c, role: "control", critical: "m_cfg" });
      await t.step({ dir: b, role: "variant", critical: "m_cfg" });
    },
  },
];
