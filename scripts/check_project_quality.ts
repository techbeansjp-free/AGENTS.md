import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parseJsonStrict, stableJson } from "./quality-support/lib/security.js";
import { isExecutionEntry } from "./quality-support/lib/entrypoint.js";
import { isRecord } from "./quality-support/types.js";

interface ProjectQualityResult {
  valid: boolean;
  errors: string[];
  checks: string[];
}

interface QualityContractTarget {
  kind: "file" | "packageField";
  name: string;
  beforeSha256: string;
  afterSha256: string;
}

interface QualityContractProposal {
  proposalId: string;
  status: "staged";
  fromVersion: number;
  toVersion: number;
  owner: string;
  rationale: string;
  rollback: string;
  targets: QualityContractTarget[];
}

interface QualityContractProposalRegistry {
  schemaVersion: "agent-skill-chain/trusted-quality-proposals/v1";
  proposals: QualityContractProposal[];
}

const PROPOSAL_REGISTRY = ".github/trusted-quality-proposals.json";
const PROTECTED_FILES = [
  "scripts/quality-support/lib/security.ts",
  "scripts/quality-support/lib/entrypoint.ts",
  "scripts/quality-support/types.ts",
  ".github/workflows/ci.yml",
  ".github/workflows/trusted-quality.yml",
  ".prettierignore",
  "cucumber.mjs",
  "eslint.config.mjs",
  "package-lock.json",
  "scripts/check_project_quality.ts",
  "scripts/check_source_quality.ts",
  "scripts/run_cucumber_shards.ts",
  "src/domain/staging.ts",
  "src/lib/entrypoint.ts",
  "src/lib/security.ts",
  "tsconfig.json",
  "tsconfig.build.json",
] as const;
const V05_PROTECTED_FILES = [
  "scripts/quality-support/legacy-policy-metadata.json",
  ".github/workflows/ci.yml",
  ".github/workflows/trusted-quality.yml",
  ".github/workflows/release.yml",
  ".github/workflows/native-verification.yml",
  "eslint.config.mjs",
  "package.json",
  "package-lock.json",
  "scripts/check_project_quality.ts",
  "scripts/check_source_quality.ts",
  "scripts/quality-support/domain/conformance.ts",
  "scripts/quality-support/domain/enforcement.ts",
  "scripts/quality-support/domain/policy.ts",
  "scripts/quality-support/domain/project-choice-diff.ts",
  "scripts/quality-support/domain/project-choice-shrink.ts",
  "scripts/quality-support/domain/project-rule-retirement.ts",
  "scripts/quality-support/domain/provider-capability.ts",
  "scripts/quality-support/domain/reviewer-provider.ts",
  "scripts/quality-support/domain/role.ts",
  "scripts/quality-support/domain/routing-independence.ts",
  "scripts/quality-support/domain/staging-layout.ts",
  "scripts/quality-support/domain/staging.ts",
  "scripts/quality-support/domain/verification-run.ts",
  "scripts/quality-support/domain/worktree-removal-safety.ts",
  "scripts/quality-support/lib/atomic.ts",
  "scripts/quality-support/lib/entrypoint.ts",
  "scripts/quality-support/lib/package-root.ts",
  "scripts/quality-support/lib/process.ts",
  "scripts/quality-support/lib/security.ts",
  "scripts/quality-support/lib/version.ts",
  "scripts/quality-support/types.ts",
] as const;
const PROTECTED_PACKAGE_FIELDS = [
  "agentSkillChain.qualityContractVersion",
  "devDependencies",
  "engines",
  "type",
] as const;
const SHA256 = /^[a-f0-9]{64}$/u;

const EXPECTED_SCRIPTS: Record<string, string> = {
  clean: "node --import tsx scripts/clean.ts",
  compile: "node --import tsx scripts/compile.ts",
  build: "npm run compile && node --import tsx scripts/build.ts",
  "directories:check": "node --import tsx scripts/check_directory_guides.ts",
  "skills:check": "node --import tsx scripts/check_skill_templates.ts",
  "cli:check": "node --import tsx scripts/check_cli_contract.ts",
  "project:quality": "node --import tsx scripts/check_project_quality.ts",
  lint: "eslint .",
  "format:check":
    'prettier --check "{src,bin,scripts,test}/**/*.{ts,json}" ".agent-skill-chain/**/*.json" "*.{json,mjs}" ".github/**/*.{json,yml}"',
  "format:write":
    'prettier --write "{src,bin,scripts,test}/**/*.{ts,json}" ".agent-skill-chain/**/*.json" "*.{json,mjs}" ".github/**/*.{json,yml}"',
  typecheck: "tsc -p tsconfig.json --noEmit",
  "source:check": "node --import tsx scripts/check_source_quality.ts",
  "docs:format": "node --import tsx scripts/check_japanese_docs.ts",
  "test:format": "node --import tsx scripts/check_gherkin_format.ts",
  "package:check": "node --import tsx scripts/check_package_contents.ts",
  test: "npm run compile --silent && node --import tsx ./node_modules/@cucumber/cucumber/bin/cucumber.js --config cucumber.mjs",
  "test:unit":
    "npm run compile --silent && node --import tsx ./node_modules/@cucumber/cucumber/bin/cucumber.js --config cucumber.mjs --tags @unit",
  "test:integration":
    "npm run compile --silent && node --import tsx ./node_modules/@cucumber/cucumber/bin/cucumber.js --config cucumber.mjs --tags @integration",
  "test:e2e":
    "npm run compile --silent && node --import tsx ./node_modules/@cucumber/cucumber/bin/cucumber.js --config cucumber.mjs --tags @e2e",
  "trace:check": "node --import tsx scripts/check_trace.ts",
  "architecture:check": "node --import tsx scripts/check_dependency_graph.ts",
  "audit:check": "node --import tsx scripts/check_file_audit.ts",
  "conformance:check": "node --import tsx scripts/check_conformance.ts",
  quality:
    "npm run lint && npm run format:check && npm run typecheck && npm run source:check && npm test",
};

/**
 * `EXPECTED_SCRIPTS`の値に加えて受理する形（Issue #1508）。
 *
 * **両方を受理するのは前方互換のためである。** 必須checkのbase validatorは、候補の
 * `package.json` scriptsをbase側のこの表で照合する。新しい形だけを受理する版と`test`の
 * 切り替えを同じPRにすると、base側の旧い表が切り替えを拒否する。この版を既定branchへ
 * 入れた後の別PRで`test`を切り替える。直列の形は全scenarioを実行するため緩和ではない。
 */
const ACCEPTED_ALTERNATIVE_SCRIPTS: Readonly<Record<string, string>> = {
  test: "npm run compile --silent && node --import tsx scripts/run_cucumber_shards.ts",
};

/**
 * 配布前品質検証のgate集合。**consumerの準備工程では実行しない。**
 *
 * `prepack`はgit依存installの準備でpnpmが実行する。品質gateをそこへ置くと、`.git`の無い
 * 展開先で`git ls-files`依存の検査が必ず落ち、配布経路が成立しない（Issue #965）。
 */
const DISTRIBUTION_GATES = [
  "project:quality",
  "quality",
  "build",
  "docs:format",
  "test:format",
  "trace:check",
  "architecture:check",
  "conformance:check",
  "audit:check",
  "package:check",
] as const;

/** 新しい形。`prepack`はbuildだけを行い、品質gateは`verify:distribution`が持つ。 */
const DISTRIBUTION_PREPARE_COMMAND = "npm run build";

/**
 * `prepack`と配布前品質検証の組が、現行の形か新しい形のいずれかであることを検査する。
 *
 * **両方を受理するのは前方互換のためである。** 新しい形へ移すには`prepack`の内容を変える
 * 必要があり、この検査自体がprotected fileにあるため、proposal registryによる二段階の
 * 承認を経る。基盤段階でこの検査が両方を受理していなければ、activation段階が提出できない。
 */
function validateDistributionScripts(
  scripts: Record<string, unknown>,
): string[] {
  const prepack = typeof scripts.prepack === "string" ? scripts.prepack : "";
  const gates = DISTRIBUTION_GATES.map((gate) => `npm run ${gate}`).join(
    " && ",
  );
  if (prepack === DISTRIBUTION_PREPARE_COMMAND) {
    const errors: string[] = [];
    if (scripts.prepare !== DISTRIBUTION_PREPARE_COMMAND)
      errors.push(
        `prepackを${DISTRIBUTION_PREPARE_COMMAND}にする場合、prepareも同じ内容が必要です`,
      );
    if (scripts["verify:distribution"] !== gates)
      errors.push(
        "verify:distributionは配布前品質gateを順序どおり完全一致で宣言しなければなりません",
      );
    return errors;
  }
  if (prepack !== gates) return ["prepack scriptを自己緩和できません"];
  if (
    scripts.prepare !== undefined &&
    scripts.prepare !== DISTRIBUTION_PREPARE_COMMAND
  )
    return [`prepareは${DISTRIBUTION_PREPARE_COMMAND}でなければなりません`];
  return [];
}

function assertDirectFile(root: string, relative: string): void {
  const parts = relative.split(path.sep);
  for (let end = 1; end <= parts.length; end++) {
    if (fs.lstatSync(path.join(root, ...parts.slice(0, end))).isSymbolicLink())
      throw new Error(`indirect configuration path: ${relative}`);
  }
  const stat = fs.lstatSync(path.join(root, relative));
  if (!stat.isFile())
    throw Object.assign(
      new Error(`configuration is not a regular file: ${relative}`),
      { code: stat.isDirectory() ? "EISDIR" : "EINVAL" },
    );
}

function readObject(
  file: string,
  root = path.dirname(file),
): Record<string, unknown> {
  assertDirectFile(root, path.relative(root, file));
  const value = parseJsonStrict(fs.readFileSync(file, "utf8"), file);
  if (!isRecord(value)) throw new Error(`${file}はobjectでなければなりません`);
  return value;
}

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function packageField(
  metadata: Record<string, unknown>,
  field: (typeof PROTECTED_PACKAGE_FIELDS)[number],
): unknown {
  if (field !== "agentSkillChain.qualityContractVersion")
    return metadata[field];
  if (typeof metadata.version === "string" && /^0\.5\./u.test(metadata.version))
    return metadata.qualityContractVersion;
  return isRecord(metadata.agentSkillChain)
    ? metadata.agentSkillChain.qualityContractVersion
    : undefined;
}

function qualityContractVersion(metadata: Record<string, unknown>): number {
  const value = packageField(
    metadata,
    "agentSkillChain.qualityContractVersion",
  );
  if (!Number.isInteger(value) || typeof value !== "number" || value < 1)
    throw new Error(
      "品質契約のqualityContractVersionは1以上の整数でなければなりません",
    );
  return value;
}

export function normalizeLockfileForProtection(raw: string): string {
  const parsed = parseJsonStrict(raw, "package-lock.json");
  if (!isRecord(parsed)) return raw;
  const normalized: Record<string, unknown> = { ...parsed };
  delete normalized.version;
  if (isRecord(normalized.packages)) {
    const packages: Record<string, unknown> = { ...normalized.packages };
    const own = packages[""];
    if (isRecord(own)) {
      const ownWithoutVersion: Record<string, unknown> = { ...own };
      delete ownWithoutVersion.version;
      packages[""] = ownWithoutVersion;
    }
    normalized.packages = packages;
  }
  return stableJson(normalized);
}

type ProtectedFileRead =
  { readonly content: string | Buffer } | { readonly reason: string };

/**
 * 保護対象fileの内容を読む。
 *
 * **欠損を未捕捉例外にしない。** この関数はenforcement exportである
 * `checkProjectQualityContract`の内側で呼ばれ、同exportは構造化された`errors`を返す契約を持つ。
 * 例外はその契約に反し、「保護対象fileが候補で削除された」という現実の事故・攻撃の形を
 * error名ではなくstack traceとして現す。読めない場合は理由を返し、呼び出し側がerrorへ積む。
 *
 * **欠損と読めないことを区別する。** 前者は削除、後者は権限・種別の異常であり、
 * 次に採る操作が違う。
 */
function protectedFileContent(
  root: string,
  relative: string,
): ProtectedFileRead {
  const absolute = path.join(root, relative);
  let raw: Buffer;
  try {
    assertDirectFile(root, relative);
    raw = fs.readFileSync(absolute);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      reason:
        code === "ENOENT"
          ? "存在しません"
          : `読み取れません（${code ?? "不明"}）`,
    };
  }
  if (relative === "package.json" || relative === "v05/package.json") {
    const value = parseJsonStrict(raw.toString("utf8"), relative);
    if (!isRecord(value)) return { reason: "manifest is not an object" };
    delete value.version;
    delete value.qualityContractVersion;
    if (isRecord(value.agentSkillChain))
      delete value.agentSkillChain.qualityContractVersion;
    return { content: stableJson(value) };
  }
  return {
    content:
      relative === "package-lock.json"
        ? normalizeLockfileForProtection(raw.toString("utf8"))
        : raw,
  };
}

/**
 * 保護対象fileの読み取り失敗を、どちら側かとrelative pathと理由で名指しする。
 *
 * **文言をここだけが持つ。** snapshot経路と値取り出し経路が別々の文言を持つと、
 * 同じ失敗が呼び出し位置ごとに違う診断になる（Issue #1111）。
 *
 * **絶対pathとfile内容を含めない。** 相対pathと理由だけで次の操作は決まり、
 * 絶対pathはhost構成を、内容は保護対象の中身を漏らす。
 */
function protectedReadError(
  side: "trusted" | "candidate",
  relative: string,
  reason: string,
): string {
  return `${side === "trusted" ? "trusted base" : "候補"}の保護対象file ${relative} が${reason}`;
}

/**
 * 保護対象fileをtextとして読む。
 *
 * **読み取り失敗だけを理由へ変換する。** 読み取れたあとの内容検証は呼び出し側が
 * 従来どおり行う。両者を同じcatchへ入れると、削除・権限異常と内容不正が同じ
 * 診断になり、次に採る操作を選べなくなる（FR-1111-03）。
 */
function protectedFileText(
  root: string,
  relative: string,
): { text: string } | { reason: string } {
  const read = protectedFileContent(root, relative);
  if ("reason" in read) return { reason: read.reason };
  return {
    text:
      typeof read.content === "string"
        ? read.content
        : read.content.toString("utf8"),
  };
}

/**
 * 候補側の`PROTECTED_FILES`をsourceから静的に取り出す。
 *
 * **候補のcodeを実行しない。** base validatorはcandidateのscriptもその依存も走らせない。
 * 取り出せない場合は`undefined`を返し、呼び出し側がfail-closedで拒否する。
 */
function candidateProtectedFiles(
  root: string,
  v05 = false,
): { files: readonly string[] } | { reason: string } {
  const relative = "scripts/check_project_quality.ts";
  /**
   * **`existsSync`で分岐しない。** 同名のdirectoryが置かれた場合は真を返し、
   * 続く`readFileSync`がEISDIRで未捕捉throwになる（Issue #1111）。
   * 読み取りそのものの結果で分岐する。
   */
  const read = protectedFileText(root, relative);
  if ("reason" in read)
    return { reason: protectedReadError("candidate", relative, read.reason) };
  const block = new RegExp(
    `const ${v05 ? "V05_PROTECTED_FILES" : "PROTECTED_FILES"} = \\[([^\\]]*)\\] as const;`,
    "u",
  ).exec(read.text);
  if (!block?.[1])
    return {
      reason:
        "候補のPROTECTED_FILESを読み取れません。保護対象の追加を検証できないため拒否します",
    };
  return {
    files: [...block[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]!),
  };
}

/**
 * 保護対象のsnapshotを作る。
 *
 * **読めなかったfileはsnapshotへ載せず、どちら側かを名指しして`errors`へ積む。**
 * trusted側の欠損は基準の破損、candidate側の欠損は候補の異常であり意味が違う。
 *
 * **fail-closedを成立させるのは`errors`への追加であって、snapshotへ載せないことではない。**
 * 後段の`actualChanges`は`after === undefined`をskipするため、載せないだけなら
 * 候補による保護対象fileの削除が変更として検出されずに通る。空hashや既定値で
 * 代替しないのは偽の一致を作らないためであり、それ自体は安全側の根拠にならない。
 */
function protectedSnapshot(
  root: string,
  metadata: Record<string, unknown>,
  side: "trusted" | "candidate",
  errors: string[],
  files: readonly string[] = PROTECTED_FILES,
): Map<string, string> {
  const snapshot = new Map<string, string>();
  for (const relative of files) {
    const read = protectedFileContent(root, relative);
    if ("reason" in read) {
      errors.push(protectedReadError(side, relative, read.reason));
      continue;
    }
    snapshot.set(`file:${relative}`, sha256(read.content));
  }
  for (const field of PROTECTED_PACKAGE_FIELDS)
    snapshot.set(
      `packageField:${field}`,
      sha256(stableJson(packageField(metadata, field))),
    );
  return snapshot;
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

/**
 * proposal targetの名前の形を確かめる。fileはrepo内の相対path（`/`区切り、
 * `.`・`..`・空の段なし）、packageFieldは`.`区切りの識別子に限る。
 * **保護対象の一覧とは照合しない。** 一覧との照合は新規proposalだけが受ける。
 */
function targetNameShape(kind: "file" | "packageField", name: string): boolean {
  if (kind === "packageField")
    return /^[A-Za-z_$][\w$-]*(?:\.[A-Za-z_$][\w$-]*)*$/u.test(name);
  return name
    .split("/")
    .every(
      (segment) =>
        segment !== "" &&
        segment !== "." &&
        segment !== ".." &&
        /^[\w.@+-]+$/u.test(segment),
    );
}

/**
 * 新規proposal（trusted側のregistryに無いもの）のtargetが、今の保護対象の中にあるかを確かめる。
 *
 * **履歴のproposalには問わない。** 保護から外したfileを指す登録済みproposalが残っていても、
 * 後のPRを拒否しない（Issue #2469）。外すこと自体は`scripts/check_project_quality.ts`の変更なので、
 * 事前の登録が無ければ`validateTrustedQualityMigration`の照合で拒否される。
 */
function newProposalTargetErrors(
  proposal: QualityContractProposal,
  files: readonly string[],
): string[] {
  return proposal.targets
    .filter((target) =>
      target.kind === "file"
        ? !files.some((item) => item === target.name)
        : !PROTECTED_PACKAGE_FIELDS.some((item) => item === target.name),
    )
    .map(
      (target) =>
        `${proposal.proposalId}.${target.kind}:${target.name}は現在の保護対象ではありません`,
    );
}

function readProposalRegistry(file: string): QualityContractProposalRegistry {
  const value = readObject(file, path.dirname(path.dirname(file)));
  if (
    !exactKeys(value, ["schemaVersion", "proposals"]) ||
    value.schemaVersion !== "agent-skill-chain/trusted-quality-proposals/v1" ||
    !Array.isArray(value.proposals)
  )
    throw new Error(`${file}のtrusted品質proposal registryが不正です`);
  const proposals: QualityContractProposal[] = [];
  const ids = new Set<string>();
  for (const rawProposal of value.proposals) {
    if (
      !isRecord(rawProposal) ||
      !exactKeys(rawProposal, [
        "proposalId",
        "status",
        "fromVersion",
        "toVersion",
        "owner",
        "rationale",
        "rollback",
        "targets",
      ]) ||
      typeof rawProposal.proposalId !== "string" ||
      !/^TQP-[A-Z0-9][A-Z0-9-]*$/u.test(rawProposal.proposalId) ||
      ids.has(rawProposal.proposalId) ||
      rawProposal.status !== "staged" ||
      typeof rawProposal.fromVersion !== "number" ||
      !Number.isInteger(rawProposal.fromVersion) ||
      typeof rawProposal.toVersion !== "number" ||
      !Number.isInteger(rawProposal.toVersion) ||
      rawProposal.toVersion !== rawProposal.fromVersion + 1 ||
      typeof rawProposal.owner !== "string" ||
      rawProposal.owner.trim() === "" ||
      typeof rawProposal.rationale !== "string" ||
      rawProposal.rationale.trim().length < 12 ||
      typeof rawProposal.rollback !== "string" ||
      rawProposal.rollback.trim().length < 12 ||
      !Array.isArray(rawProposal.targets) ||
      rawProposal.targets.length < 2
    )
      throw new Error(`${file}のtrusted品質proposalが不正です`);
    const targets: QualityContractTarget[] = [];
    const targetKeys = new Set<string>();
    for (const rawTarget of rawProposal.targets) {
      if (
        !isRecord(rawTarget) ||
        !exactKeys(rawTarget, [
          "kind",
          "name",
          "beforeSha256",
          "afterSha256",
        ]) ||
        (rawTarget.kind !== "file" && rawTarget.kind !== "packageField") ||
        typeof rawTarget.name !== "string" ||
        typeof rawTarget.beforeSha256 !== "string" ||
        !SHA256.test(rawTarget.beforeSha256) ||
        typeof rawTarget.afterSha256 !== "string" ||
        !SHA256.test(rawTarget.afterSha256) ||
        rawTarget.beforeSha256 === rawTarget.afterSha256
      )
        throw new Error(`${file}のtrusted品質proposal targetが不正です`);
      // 登録済みのproposalは削除も変更もできないので、後で保護から外したtargetも
      // 履歴に残る。ここでは名前の形だけを確かめ、今の保護対象かどうかは
      // 新規proposalにだけ`newProposalTargetErrors`で問う（Issue #2469）。
      const key = `${rawTarget.kind}:${rawTarget.name}`;
      if (
        !targetNameShape(rawTarget.kind, rawTarget.name) ||
        targetKeys.has(key)
      )
        throw new Error(`${file}のtrusted品質proposal target境界が不正です`);
      targetKeys.add(key);
      targets.push({
        kind: rawTarget.kind,
        name: rawTarget.name,
        beforeSha256: rawTarget.beforeSha256,
        afterSha256: rawTarget.afterSha256,
      });
    }
    ids.add(rawProposal.proposalId);
    proposals.push({
      proposalId: rawProposal.proposalId,
      status: rawProposal.status,
      fromVersion: rawProposal.fromVersion,
      toVersion: rawProposal.toVersion,
      owner: rawProposal.owner,
      rationale: rawProposal.rationale,
      rollback: rawProposal.rollback,
      targets,
    });
  }
  return {
    schemaVersion: "agent-skill-chain/trusted-quality-proposals/v1",
    proposals,
  };
}

const PROPOSAL_DESCRIPTION_FIELDS = ["owner", "rationale", "rollback"] as const;

function proposalContract(
  proposal: QualityContractProposal,
): Record<string, unknown> {
  const contract: Record<string, unknown> = { ...proposal };
  for (const field of PROPOSAL_DESCRIPTION_FIELDS) delete contract[field];
  return contract;
}

function targetMap(proposal: QualityContractProposal): Map<string, string> {
  return new Map(
    proposal.targets.map((target) => [
      `${target.kind}:${target.name}`,
      `${target.beforeSha256}:${target.afterSha256}`,
    ]),
  );
}

function sameMap(
  left: Map<string, string>,
  right: Map<string, string>,
): boolean {
  return (
    left.size === right.size &&
    [...left].every(([key, value]) => right.get(key) === value)
  );
}

/**
 * 新たに保護対象へ加えるfileを、同じPRで変更させない。
 *
 * **base validatorは自分の`PROTECTED_FILES`でsnapshotを取るため、候補が追加した対象は
 * hash照合を受けない。** そのため保護対象へ加えるのと同時に、悪意ある版を初期値として
 * 封印できてしまう。2026-08-27の実測では、backdoorを追記したfileを保護対象へ加える候補が
 * `valid: true`で通った。
 *
 * 追加分はtrusted側と候補側で同一内容であることを要求する。読み取れない場合は拒否する。
 * **この検査自体がbase側で走るため、効くのは次の版上げからである。**保護追加の初回には
 * 必ず窓が開く。
 */
function validateProtectionBootstrap(
  root: string,
  trustedRoot: string,
  files: readonly string[] = PROTECTED_FILES,
): string[] {
  const candidateProtected = candidateProtectedFiles(
    root,
    files === V05_PROTECTED_FILES,
  );
  if ("reason" in candidateProtected) return [candidateProtected.reason];
  const errors: string[] = [];
  for (const relative of candidateProtected.files) {
    if (files.some((item) => item === relative)) continue;
    const trustedFile = path.join(trustedRoot, relative);
    const candidateFile = path.join(root, relative);
    if (!fs.existsSync(trustedFile) || !fs.existsSync(candidateFile)) {
      errors.push(
        `新たに保護対象へ加えるfileが双方に存在しません: ${relative}`,
      );
      continue;
    }
    if (
      sha256(fs.readFileSync(trustedFile)) !==
      sha256(fs.readFileSync(candidateFile))
    )
      errors.push(
        `新たに保護対象へ加えるfileを同じPRで変更できません: ${relative}`,
      );
  }
  return errors;
}

function validateTrustedQualityMigration(
  root: string,
  trustedRoot: string,
  metadata: Record<string, unknown>,
  trustedMetadata: Record<string, unknown>,
  files: readonly string[] = PROTECTED_FILES,
): string[] {
  const errors: string[] = [];
  const trustedRegistry = readProposalRegistry(
    path.join(trustedRoot, PROPOSAL_REGISTRY),
  );
  const candidateRegistry = readProposalRegistry(
    path.join(root, PROPOSAL_REGISTRY),
  );
  const trustedById = new Map(
    trustedRegistry.proposals.map((proposal) => [
      proposal.proposalId,
      proposal,
    ]),
  );
  const candidateById = new Map(
    candidateRegistry.proposals.map((proposal) => [
      proposal.proposalId,
      proposal,
    ]),
  );
  const newProposalIds = candidateRegistry.proposals
    .filter((proposal) => !trustedById.has(proposal.proposalId))
    .map((proposal) => proposal.proposalId);
  for (const trustedProposal of trustedRegistry.proposals) {
    const candidateProposal = candidateById.get(trustedProposal.proposalId);
    if (candidateProposal === undefined) {
      errors.push(
        `${trustedProposal.proposalId}のtrusted品質proposalは削除できません`,
      );
      continue;
    }
    if (
      stableJson(proposalContract(candidateProposal)) !==
      stableJson(proposalContract(trustedProposal))
    )
      errors.push(
        `${trustedProposal.proposalId}のtrusted品質proposalの契約fieldは変更できません`,
      );
  }
  const trustedVersion = qualityContractVersion(trustedMetadata);
  const candidateVersion = qualityContractVersion(metadata);
  const trustedSnapshot = protectedSnapshot(
    trustedRoot,
    trustedMetadata,
    "trusted",
    errors,
    files,
  );
  const candidateSnapshot = protectedSnapshot(
    root,
    metadata,
    "candidate",
    errors,
    files,
  );
  errors.push(...validateProtectionBootstrap(root, trustedRoot, files));
  for (const proposal of candidateRegistry.proposals) {
    if (trustedById.has(proposal.proposalId)) continue;
    errors.push(...newProposalTargetErrors(proposal, files));
    if (
      proposal.fromVersion !== trustedVersion ||
      proposal.toVersion !== trustedVersion + 1
    )
      errors.push(
        `${proposal.proposalId}は現在のtrusted品質契約versionから1段階だけ提案してください`,
      );
    const targets = targetMap(proposal);
    const versionTarget = targets.get(
      "packageField:agentSkillChain.qualityContractVersion",
    );
    const expectedVersionTarget = `${trustedSnapshot.get("packageField:agentSkillChain.qualityContractVersion")}:${sha256(stableJson(proposal.toVersion))}`;
    if (versionTarget !== expectedVersionTarget)
      errors.push(
        `${proposal.proposalId}はqualityContractVersionの一段階更新をtargetへ含めてください`,
      );
    for (const target of proposal.targets) {
      const key = `${target.kind}:${target.name}`;
      if (trustedSnapshot.get(key) !== target.beforeSha256)
        errors.push(
          `${proposal.proposalId}.${key}のbefore hashがtrustedと不一致です`,
        );
    }
  }
  const actualChanges = new Map<string, string>();
  for (const [key, before] of trustedSnapshot) {
    const after = candidateSnapshot.get(key);
    if (after !== before && after !== undefined)
      actualChanges.set(key, `${before}:${after}`);
  }
  if (actualChanges.size === 0) {
    if (candidateVersion !== trustedVersion)
      errors.push("protected差分なしで品質契約versionを変更できません");
    return errors;
  }
  if (newProposalIds.length > 0)
    errors.push(
      `品質契約を有効化するPRで新規proposalを同時登録できません: ${newProposalIds.join(", ")}`,
    );
  const approved = trustedRegistry.proposals.find(
    (proposal) =>
      proposal.fromVersion === trustedVersion &&
      proposal.toVersion === candidateVersion &&
      sameMap(targetMap(proposal), actualChanges),
  );
  if (!approved)
    errors.push(
      "candidateのtrusted品質契約変更はbaseで事前登録済みのversioned staged proposalと完全一致しません",
    );
  return errors;
}

/**
 * Proposed base-first v0.5 cutover. Never execute candidate code here.
 * These configuration bytes require owner review before this validator reaches base.
 * This is not a version-based exemption: every listed file must match exactly.
 */
const V05_CUTOVER_CONFIGURATION: Readonly<Record<string, string>> = {
  "scripts/quality-support/legacy-policy-metadata.json":
    "7b967462998ef8b3ce35f1699129819855e1e59281cbe83d4da4acc94f15ae97",
  ".github/workflows/ci.yml":
    "dabfeab4a8c9689324f81089e88ee8335d6f6af83030ada9aad2e47a08dc9059",
  ".github/workflows/trusted-quality.yml":
    "4db2dffa88db797f6a5946b9fa57aaee77f0494ed000fa12a7cfbea6211f80b0",
  ".github/workflows/release.yml":
    "97e94d828f62ebd2b2180bcdfa372385cb28d67197d9ad29592d92332baca72a",
  "eslint.config.mjs":
    "6466cbe9cc2b060e19842a2ed0ec1746e64185456bc0561a11a27b4e3ab7b77b",
  "package.json":
    "30124caa46864c28fa26df7146ea4a79a253b98cdcd98e583c1b440e857cdaee",
  "package-lock.json":
    "f4d9b7dacbc6bf0ad5d2a534119068e4bf8270ccd6701c7f3e96e68c77fa880a",
  "scripts/check_source_quality.ts":
    "08e7676f45b33fd1173701b0f9092465bd8056ffff093509fefd4412ce45135b",
  "scripts/quality-support/domain/conformance.ts":
    "5bbe6b3806b4d9c055b856fb159b126acb267744044c8e5e7885da787dda87fc",
  "scripts/quality-support/domain/enforcement.ts":
    "dc2fa3b719229ece859e0625b60e20523febf7518ef96cde3997457db0f77acf",
  "scripts/quality-support/domain/policy.ts":
    "81a141e0ce58a6704abfc5ce38a533b356d447ee6907096c0bd9458441509eb3",
  "scripts/quality-support/domain/project-choice-diff.ts":
    "59ac6f602c7be18d9ab771aabd7887be34bd4820cc76087e594aabb33ce6aaf3",
  "scripts/quality-support/domain/project-choice-shrink.ts":
    "4e07cdcc92eb4d6c9830434cad564cf314711578d7977def1053f248df54b3c0",
  "scripts/quality-support/domain/project-rule-retirement.ts":
    "e4d768c435da819b2719b5cba4c023aa716d8b81fc72d7c7aaab73c1a5625d8f",
  "scripts/quality-support/domain/provider-capability.ts":
    "4afec4da34bb5d2558779725e90b1c7ba8b6f13ce33048af26c941f512b7bac0",
  "scripts/quality-support/domain/reviewer-provider.ts":
    "d8d7010b12312de83187449b824d61216421efc8d7d8b117cf6692f8309f0227",
  "scripts/quality-support/domain/role.ts":
    "8b4d9f92a90730e141d6b5bf42f4b07b693153541cc20a82384ccf57cd544055",
  "scripts/quality-support/domain/routing-independence.ts":
    "73b04ad25954df0ca943f7ae1af1c88133866d2f41b5a063e1a163049e2f01a2",
  "scripts/quality-support/domain/staging-layout.ts":
    "df050ab3be7d0728a52aa22f83f5aca27b6c22d9f823f61013145d829be5bf83",
  "scripts/quality-support/domain/staging.ts":
    "b99d0156422b18b2e259e0082a943c2145d0b4550edda8fdcb457f4f16f752c4",
  "scripts/quality-support/domain/verification-run.ts":
    "120ffe54e27e1af91129b7654df76b9537743014465b45598173b30ffd78f6f1",
  "scripts/quality-support/domain/worktree-removal-safety.ts":
    "803f64ffe577cf55d9afe235fd80e46d870f3ccebb4cda265a58148522fee44c",
  "scripts/quality-support/lib/atomic.ts":
    "41689691a044bcc1ad96b004809f01f49b7429c8f8c7501e2a0b98af0c9f0929",
  "scripts/quality-support/lib/entrypoint.ts":
    "178ce8b5865a9e07da7172aeae4bd64b5b9613832c9641e50760ef84cf3db115",
  "scripts/quality-support/lib/package-root.ts":
    "15ae8198a1cee21dd81b33a0a2049a8b1f4da15fc8a79cdfbd4f4ade86de0437",
  "scripts/quality-support/lib/process.ts":
    "1387cacafc2927d175157fcc7d49654310a236300588fbb197cb337dc989a8e2",
  "scripts/quality-support/lib/security.ts":
    "b1a4a142955ea7d215ce7d051cf0ad17ec3f03d5e1c62ac5539da1139d6bb873",
  "scripts/quality-support/lib/version.ts":
    "c138a851f4b7faa09b0278cac292a83492a44b03e5d11b69de1b40a1f4a71db7",
  "scripts/quality-support/types.ts":
    "6a8aa7654cc1c215ecd00e792fa8a5042cf5456c053db61ba25a7ef0225a4858",
};

const V05_RETIRED_CONFIGURATION = [
  "src/types.ts",
  "cucumber.mjs",
  "scripts/run_cucumber_shards.ts",
  "src/domain/staging.ts",
  "src/lib/entrypoint.ts",
  "src/lib/security.ts",
  "tsconfig.build.json",
  "v05/package.json",
] as const;

function retiredConfigurationErrors(root: string): string[] {
  return V05_RETIRED_CONFIGURATION.flatMap((name) => {
    try {
      fs.lstatSync(path.join(root, name));
      return [`retired v0.4 configuration must be absent: ${name}`];
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT"
        ? []
        : [`cannot inspect retired configuration: ${name}`];
    }
  });
}

function checkV05Cutover(
  root: string,
  trustedRoot?: string,
): ProjectQualityResult {
  const errors: string[] = [];
  if (!trustedRoot)
    return {
      valid: false,
      errors: ["v0.5 cutover requires trusted base"],
      checks: [],
    };
  errors.push(...retiredConfigurationErrors(root));
  const expected = { ...V05_CUTOVER_CONFIGURATION };
  for (const name of ["scripts/check_project_quality.ts", PROPOSAL_REGISTRY]) {
    try {
      expected[name] = sha256(fs.readFileSync(path.join(trustedRoot, name)));
    } catch {
      errors.push(`trusted configuration unavailable: ${name}`);
    }
  }
  for (const [name, digest] of Object.entries(expected)) {
    try {
      const absolute = path.join(root, name);
      assertDirectFile(root, name);
      if (
        !fs.lstatSync(absolute).isFile() ||
        sha256(fs.readFileSync(absolute)) !== digest
      )
        errors.push(`unapproved v0.5 configuration: ${name}`);
    } catch {
      errors.push(`unreadable or indirect v0.5 configuration: ${name}`);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    checks: [
      "owner-reviewed v0.5 configuration bytes",
      "base validator and proposal registry preserved; candidate code not executed",
    ],
  };
}

// Distribution retirement is a trusted-base development check, not an installed policy.
// Only the current static declaration forms are accepted. If they change, the
// reviewer must establish the new representation before relying on this check.
function retirementInventory(root: string) {
  const read = (relative: string) => {
    assertDirectFile(root, path.join(...relative.split("/")));
    return fs.readFileSync(path.join(root, relative), "utf8");
  };
  const inventory = parseJsonStrict(read("src/runtime-files.json"), "runtime-files.json");
  if (!Array.isArray(inventory) || !inventory.every(value => typeof value === "string"))
    throw new Error("runtime-files.json is not a string array");
  const source = ts.createSourceFile("project-assets.mjs", read("src/project-assets.mjs"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const diagnostics = (source as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  if (diagnostics.length) throw new Error("project-assets.mjs has syntax errors");
  const constants = new Map<string, ts.Expression>();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const name = declaration.name.text;
      if (constants.has(name)) throw new Error("duplicate constant declaration");
      constants.set(name, declaration.initializer);
    }
  }
  const fields = (value: ts.Expression | undefined) => {
    if (!value || !ts.isObjectLiteralExpression(value)) throw new Error("expected static object declaration");
    const result = new Map<string, ts.Expression>();
    for (const property of value.properties) {
      if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)))
        throw new Error("expected named static object property");
      if (result.has(property.name.text)) throw new Error("duplicate object property");
      result.set(property.name.text, property.initializer);
    }
    return result;
  };
  // Inventory values are frozen at construction. Identity entries cannot be
  // removed or reassigned later, including through a reference to the same row.
  const frozen = (value: ts.Expression | undefined): ts.Expression => {
    if (!value || !ts.isCallExpression(value) || value.arguments.length !== 1 ||
        !ts.isPropertyAccessExpression(value.expression) ||
        !ts.isIdentifier(value.expression.expression) || value.expression.expression.text !== "Object" ||
        value.expression.name.text !== "freeze") {
      throw new Error("expected immutable static declaration");
    }
    return value.arguments[0];
  };
  const retired = frozen(constants.get("retiredAssetPaths"));
  if (!ts.isArrayLiteralExpression(retired) || !retired.elements.every(ts.isStringLiteral))
    throw new Error("retiredAssetPaths is not a literal path array");
  const retiredPaths = new Set<string>(retired.elements.map(element => (element as ts.StringLiteral).text));
  const literalId = (value: ts.Expression | undefined) => {
    const literal = value && ts.isIdentifier(value) ? constants.get(value.text) : value;
    if (!literal || !ts.isStringLiteral(literal) || !literal.text) throw new Error("unresolved static hook ID");
    return literal.text;
  };
  const claude = fields(frozen(constants.get("SETTINGS_HOOKS")));
  const codex = fields(frozen(constants.get("CODEX_SETTINGS_HOOKS")));
  const combined = frozen(constants.get("ALL_SETTINGS_HOOKS"));
  if (!ts.isObjectLiteralExpression(combined) || combined.properties.length !== 2 ||
      !combined.properties.every((property, index) => ts.isSpreadAssignment(property) &&
        ts.isIdentifier(property.expression) &&
        property.expression.text === ["SETTINGS_HOOKS", "CODEX_SETTINGS_HOOKS"][index])) {
    throw new Error("unresolved combined hook table");
  }
  const hookIds = new Map<string, string>();
  for (const [key, value] of claude) {
    if (codex.has(key)) throw new Error("duplicate cross-host hook key");
    hookIds.set(`Claude:${key}`, literalId(fields(frozen(value)).get("id")));
  }
  for (const [key, value] of codex) {
    const id = literalId(fields(frozen(value)).get("id"));
    if (id !== key) throw new Error("Codex hook ID must match its key");
    hookIds.set(`Codex:${key}`, id);
  }
  return { inventory: new Set<string>(inventory), retiredPaths, hookIds };
}

function retirementErrors(root: string, trustedRoot: string): string[] {
  let before, after;
  try { before = retirementInventory(trustedRoot); }
  catch { return ["trusted base の配布資産・Hook退役定義を静的に確認できません"]; }
  try { after = retirementInventory(root); }
  catch { return ["候補の配布資産・Hook退役定義を静的に確認できません"]; }
  const errors: string[] = [];
  // Canonical skill/template preimages intentionally remain available for
  // owner recovery, while managed Host entry retirement uses existing ownership.
  for (const name of before.inventory) {
    if (!after.inventory.has(name) && !after.retiredPaths.has(`.agent-skill-chain/managed-runtime/${name}`))
      errors.push(`配布runtimeの廃止pathが退役一覧にありません: ${name}`);
  }
  for (const name of before.retiredPaths) {
    if (!after.retiredPaths.has(name)) errors.push(`既知の退役pathが退役一覧から削除されています: ${name}`);
  }
  for (const [key, id] of before.hookIds) {
    if (after.hookIds.get(key) !== id) errors.push(`Hook登録keyまたはIDの廃止・改名には退役手続の検証が必要です: ${key}`);
  }
  return errors;
}

export function checkProjectQualityContract(
  root = process.cwd(),
  trustedRoot?: string,
): ProjectQualityResult {
  const errors: string[] = [];
  const checks: string[] = [];
  const metadata = readObject(path.join(root, "package.json"));
  const candidateV05 =
    typeof metadata.version === "string" &&
    /^0\.5\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(metadata.version);
  const trustedMetadata = trustedRoot
    ? readObject(path.join(trustedRoot, "package.json"))
    : undefined;
  const trustedV05 =
    typeof trustedMetadata?.version === "string" &&
    /^0\.5\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(trustedMetadata.version);
  if (trustedV05 && trustedRoot && trustedMetadata) {
    if (!candidateV05)
      return {
        valid: false,
        errors: ["v0.5 base cannot silently return to a legacy contract"],
        checks: [],
      };
    const errors = validateTrustedQualityMigration(
      root,
      trustedRoot,
      metadata,
      trustedMetadata,
      V05_PROTECTED_FILES,
    );
    errors.push(...retiredConfigurationErrors(root), ...retirementErrors(root, trustedRoot));
    return {
      valid: errors.length === 0,
      errors,
      checks: ["base-approved v0.5 configuration and staged maintenance"],
    };
  }
  if (candidateV05) return checkV05Cutover(root, trustedRoot);
  const scripts = isRecord(metadata.scripts) ? metadata.scripts : {};
  const choices = readObject(
    path.join(root, ".agent-skill-chain/project/choices/development.json"),
  );
  const quality = isRecord(choices.quality) ? choices.quality : {};
  const engines = isRecord(metadata.engines) ? metadata.engines : {};
  if (choices.packageManager !== "npm")
    errors.push(
      "project choiceのpackageManagerは実package manager npmと一致が必要です",
    );
  if (choices.runtime !== "Node.js 20以上" || engines.node !== ">=20")
    errors.push(
      "project choiceのruntimeはpackage.json.engines.nodeと一致が必要です",
    );
  if (choices.ci !== ".github/workflows/ci.yml")
    errors.push("project choiceのciは実workflow pathと一致が必要です");
  checks.push("package manager・runtime・CIのproject choice binding");
  const commandBindings: Record<string, string> = {
    lintCommand: "lint",
    formatCheckCommand: "format:check",
    formatWriteCommand: "format:write",
    typecheckCommand: "typecheck",
  };
  for (const [choice, script] of Object.entries(commandBindings)) {
    if (quality[choice] !== `npm run ${script}`)
      errors.push(`${choice}がpackage script ${script}へ一致していません`);
    if (scripts[script] !== EXPECTED_SCRIPTS[script])
      errors.push(`${script} scriptがtrusted project契約と一致していません`);
  }
  for (const [script, expected] of Object.entries(EXPECTED_SCRIPTS)) {
    const alternative = ACCEPTED_ALTERNATIVE_SCRIPTS[script];
    if (
      scripts[script] !== expected &&
      (alternative === undefined || scripts[script] !== alternative)
    )
      errors.push(`${script} scriptを自己緩和できません`);
  }
  const expectedQuality =
    "npm run lint && npm run format:check && npm run typecheck && npm run source:check && npm test";
  if (scripts.quality !== expectedQuality)
    errors.push(
      "quality scriptはlint→format→typecheck→source→testの順序が必要です",
    );
  errors.push(...validateDistributionScripts(scripts));
  checks.push("project choiceとpackage scriptの完全一致");

  const tsconfigRead = protectedFileText(root, "tsconfig.json");
  if ("reason" in tsconfigRead) {
    errors.push(
      protectedReadError("candidate", "tsconfig.json", tsconfigRead.reason),
    );
  } else {
    /**
     * **読み取れた後のparseは従来どおりthrowさせる。** 内容不正は読み取り失敗と
     * 別のpolicyであり、同じ診断へ倒すと削除と書式誤りを区別できない。
     */
    const tsconfig = parseJsonStrict(tsconfigRead.text, "tsconfig.json");
    if (!isRecord(tsconfig))
      throw new Error("tsconfig.jsonはobjectでなければなりません");
    const compilerOptions = isRecord(tsconfig.compilerOptions)
      ? tsconfig.compilerOptions
      : {};
    const include = Array.isArray(tsconfig.include)
      ? (tsconfig.include as unknown[])
      : [];
    if (
      compilerOptions.strict !== true ||
      compilerOptions.noImplicitAny !== true ||
      compilerOptions.allowJs !== false ||
      !include.includes("test/**/*.ts")
    )
      errors.push(
        "tsconfigはstrict・noImplicitAny・allowJs=false・test型検査が必要です",
      );
    checks.push("TypeScript compiler option");
  }

  const eslintRead = protectedFileText(root, "eslint.config.mjs");
  if ("reason" in eslintRead) {
    errors.push(
      protectedReadError("candidate", "eslint.config.mjs", eslintRead.reason),
    );
  } else {
    const eslint = eslintRead.text;
    for (const rule of [
      "no-explicit-any",
      "no-unsafe-argument",
      "no-unsafe-assignment",
      "no-unsafe-call",
      "no-unsafe-member-access",
      "no-unsafe-return",
    ])
      if (!eslint.includes(`@typescript-eslint/${rule}`))
        errors.push(`ESLintに${rule}がありません`);
    if (!eslint.includes('files: ["{src,bin,scripts,test}/**/*.ts"]'))
      errors.push("ESLintの型認識ruleはtestを含む全TypeScriptへ適用が必要です");
  }
  const stepsRoot = path.join(root, "test/steps");
  if (!fs.existsSync(stepsRoot)) {
    errors.push("型付きCucumber stepを検証するtest/stepsがありません");
  } else {
    const stepFiles = fs
      .readdirSync(stepsRoot, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => path.join(entry.parentPath, entry.name));
    for (const file of stepFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (
        /import\s*\{[^}]*\b(?:Given|When|Then)\b[^}]*\}\s*from\s*["']@cucumber\/cucumber["']/su.test(
          source,
        )
      )
        errors.push(
          `${path.relative(root, file)}はCucumber stepを直接importせず型付きstepDefinitionsを使用してください`,
        );
      if (!source.includes("stepDefinitions<"))
        errors.push(
          `${path.relative(root, file)}は型付きstepDefinitionsでWorld型を拘束してください`,
        );
    }
  }
  checks.push("ESLint explicit・propagated any rule");
  checks.push("testの型認識lint・型付きCucumber World binding");

  const workflowRead = protectedFileText(root, ".github/workflows/ci.yml");
  if ("reason" in workflowRead) {
    errors.push(
      protectedReadError(
        "candidate",
        ".github/workflows/ci.yml",
        workflowRead.reason,
      ),
    );
  } else {
    const projectGate = workflowRead.text.indexOf(
      "run: npm run project:quality",
    );
    const qualityGate = workflowRead.text.indexOf("run: npm run quality");
    if (projectGate < 0 || qualityGate < 0 || projectGate > qualityGate)
      errors.push(
        "CIはproject品質契約をqualityより先に実行しなければなりません",
      );
    checks.push("CI gate order");
  }

  const trustedRead = protectedFileText(
    root,
    ".github/workflows/trusted-quality.yml",
  );
  /**
   * **読み取れなかった値に依存する検査だけを飛ばす。**
   *
   * 早期returnにすると、workflow本文に一切依存しない`validateTrustedQualityMigration`
   * まで実行されない。読み取り失敗と品質契約の二段階承認違反が同時に存在するとき、
   * 後者が診断へ現れず、前者を直して再実行するまで気付けない（Issue #1125）。
   * すぐ上の`ci.yml`の読み取りが既に同じ形をしている。
   */
  if ("reason" in trustedRead) {
    errors.push(
      protectedReadError(
        "candidate",
        ".github/workflows/trusted-quality.yml",
        trustedRead.reason,
      ),
    );
  } else {
    const trustedWorkflow = trustedRead.text;
    for (const required of [
      "pull_request_target:",
      "ref: ${{ github.event.pull_request.base.sha }}",
      "ref: ${{ github.event.pull_request.head.sha }}",
      "working-directory: trusted",
      'scripts/check_project_quality.ts "--root=$GITHUB_WORKSPACE/candidate"',
    ])
      if (!trustedWorkflow.includes(required))
        errors.push(`trusted base品質gateに必須拘束がありません: ${required}`);
    if (/working-directory:\s*candidate/u.test(trustedWorkflow))
      errors.push(
        "trusted base品質gateはcandidate directoryでcommandを実行できません",
      );
    checks.push("base workflowによるcandidate設定のread-only検証");
  }
  if (trustedRoot) {
    const trustedMetadata = readObject(path.join(trustedRoot, "package.json"));
    errors.push(
      ...validateTrustedQualityMigration(
        root,
        trustedRoot,
        metadata,
        trustedMetadata,
      ),
    );
    checks.push("base事前登録済みversioned staged proposalによる品質契約更新");
  }
  return { valid: errors.length === 0, errors, checks };
}

if (isExecutionEntry(import.meta.url)) {
  const rootArgument = process.argv.find((argument) =>
    argument.startsWith("--root="),
  );
  const root = rootArgument
    ? path.resolve(rootArgument.slice("--root=".length))
    : process.cwd();
  const trustedRootArgument = process.argv.find((argument) =>
    argument.startsWith("--trusted-root="),
  );
  const trustedRoot = trustedRootArgument
    ? path.resolve(trustedRootArgument.slice("--trusted-root=".length))
    : undefined;
  const result = checkProjectQualityContract(root, trustedRoot);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.valid) process.exitCode = 1;
}
