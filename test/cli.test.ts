import { spawn, type StdioOptions } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { USAGE } from "../src/args.js";
import { run } from "../src/cli.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const bin = join(root, "dist", "bin.js");

const csv = 'id,note\n1,"a, ""b"""\n';
const records = [{ id: "1", note: 'a, "b"' }];
const json = `${JSON.stringify(records)}\n`;

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "csv2json-cli-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function tempFile(
  name: string,
  content: string | Uint8Array,
): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, content);
  return path;
}

function sink(failure?: Error) {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      if (failure === undefined) chunks.push(String(chunk));
      callback(failure);
    },
  });
  return { stream, text: () => chunks.join("") };
}

/** Stdin that fails the run if anything tries to read it. */
const unreadableStdin: AsyncIterable<Uint8Array> = {
  [Symbol.asyncIterator]() {
    throw new Error("stdin was read");
  },
};

async function call(
  argv: string[],
  input?: string | Uint8Array,
  failures: { stdout?: Error; stderr?: Error } = {},
) {
  const stdout = sink(failures.stdout);
  const stderr = sink(failures.stderr);
  const code = await run(argv, {
    stdin:
      input === undefined
        ? unreadableStdin
        : Readable.from([Buffer.from(input)]),
    stdout: stdout.stream,
    stderr: stderr.stream,
  });
  return { code, stdout: stdout.text(), stderr: stderr.text() };
}

function start(argv: string[], stdio: StdioOptions = "pipe") {
  const child = spawn(process.execPath, argv, { cwd: root, stdio });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  return { child, exit };
}

/** Runs the built command. Without `input`, stdin is left open. */
async function cli(argv: string[], input?: string) {
  const { child, exit } = start([bin, ...argv]);
  if (input !== undefined) child.stdin!.end(input);
  const [code, stdout, stderr] = await Promise.all([
    exit,
    text(child.stdout!),
    text(child.stderr!),
  ]);
  return { code, stdout, stderr };
}

function failure(code: number, message: string) {
  return { code, stdout: "", stderr: `csv2json: ${message}\n` };
}

const usageHint = 'run "csv2json --help" for usage';

describe("run", () => {
  it.each([[[]], [["-"]]])(
    "converts stdin given arguments %j",
    async (argv) => {
      await expect(call(argv, csv)).resolves.toEqual({
        code: 0,
        stdout: json,
        stderr: "",
      });
    },
  );

  it("indents by two spaces with --pretty", async () => {
    const result = await call(["--pretty"], csv);

    expect(result.stdout).toBe(`${JSON.stringify(records, null, 2)}\n`);
  });

  it.each([[";"], ["\t"]])("splits on --delimiter %j", async (delimiter) => {
    const result = await call(
      ["--delimiter", delimiter],
      `a${delimiter}b\n1,5${delimiter}2\n`,
    );

    expect(result.stdout).toBe('[{"a":"1,5","b":"2"}]\n');
  });

  it("prints [] for header-only input", async () => {
    await expect(call([], "id,name\n")).resolves.toEqual({
      code: 0,
      stdout: "[]\n",
      stderr: "",
    });
  });

  it.each([
    ["", "1:1: input is empty; expected a header row"],
    ["a,b,c\n1,2,3\n1,2\n", "3:1: expected 3 fields but found 2"],
    ["id,id\n", '1:4: duplicate column name "id"; column names must be unique'],
    ['a\n"x', "2:1: quoted field is never closed; add a closing double quote"],
  ])("rejects malformed input %j with its position", async (input, message) => {
    await expect(call([], input)).resolves.toEqual(
      failure(1, `<stdin>:${message}`),
    );
  });

  it("rejects input that is not UTF-8", async () => {
    await expect(call([], Uint8Array.of(0x61, 0xff))).resolves.toEqual(
      failure(
        1,
        "<stdin> is not valid UTF-8; convert it to UTF-8 and try again",
      ),
    );
  });

  it.each([[""], [";;"], ['"'], ["\n"], ["\r"]])(
    "rejects delimiter %j before reading input",
    async (delimiter) => {
      await expect(call([`--delimiter=${delimiter}`])).resolves.toEqual(
        failure(
          2,
          `delimiter must be a single character other than a double quote or line break (for a tab in bash, use $'\\t'); ${usageHint}`,
        ),
      );
    },
  );

  it.each([[["--nope"]], [["--delimiter"]], [["a.csv", "b.csv"]]])(
    "exits 2 with one line for usage error %j",
    async (argv) => {
      const result = await call(argv);

      expect(result.code).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(
        /^csv2json: .+; run "csv2json --help" for usage\n$/,
      );
    },
  );

  it("prints usage for --help without reading input", async () => {
    await expect(
      call(["--help", "--delimiter=;;", "missing.csv"]),
    ).resolves.toEqual({ code: 0, stdout: USAGE, stderr: "" });
  });

  it("keeps the error on one line when the path has control characters", async () => {
    const path = join(dir, "bad\n\u001bname.csv");

    await expect(call([path])).resolves.toEqual(
      failure(
        1,
        `cannot read ${join(dir, "bad name.csv")}: no such file or directory`,
      ),
    );
  });

  it("reports a stdout stream whose write throws", async () => {
    const stderr = sink();
    const stdout = sink();
    stdout.stream.write = () => {
      throw new Error("boom");
    };

    const code = await run([], {
      stdin: Readable.from([Buffer.from(csv)]),
      stdout: stdout.stream,
      stderr: stderr.stream,
    });

    expect(code).toBe(1);
    expect(stderr.text()).toBe("csv2json: cannot write output: boom\n");
  });

  it("exits 0 silently when stdout reports EPIPE", async () => {
    const epipe = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });

    await expect(call([], csv, { stdout: epipe })).resolves.toEqual({
      code: 0,
      stdout: "",
      stderr: "",
    });
  });

  it("exits 1 with a message for other stdout errors", async () => {
    await expect(
      call([], csv, { stdout: new Error("disk full") }),
    ).resolves.toEqual(failure(1, "cannot write output: disk full"));
  });

  it("keeps the exit code when stderr is broken too", async () => {
    const result = await call(["--nope"], undefined, {
      stderr: new Error("closed"),
    });

    expect(result.code).toBe(2);
  });
});

describe("csv2json command", () => {
  it("gives identical output for a file, omitted file and -", async () => {
    const path = await tempFile("same.csv", `\uFEFF${csv}`);
    const expected = { code: 0, stdout: json, stderr: "" };

    await expect(cli([path], "")).resolves.toEqual(expected);
    await expect(cli([], `\uFEFF${csv}`)).resolves.toEqual(expected);
    await expect(cli(["-"], `\uFEFF${csv}`)).resolves.toEqual(expected);
  });

  it("names the file in a parse error", async () => {
    await tempFile("data.csv", "a,b,c\n1,2,3\n1,2\n");
    const path = join(dir, "data.csv");

    await expect(cli([path], "")).resolves.toEqual(
      failure(1, `${path}:3:1: expected 3 fields but found 2`),
    );
  });

  it("exits 1 for unreadable and non-UTF-8 files", async () => {
    const invalid = await tempFile("latin1.csv", Uint8Array.of(0x61, 0xe9));
    const missing = join(dir, "missing.csv");

    await expect(cli([missing], "")).resolves.toEqual(
      failure(1, `cannot read ${missing}: no such file or directory`),
    );
    await expect(cli([dir], "")).resolves.toEqual(
      failure(1, `cannot read ${dir}: is a directory`),
    );
    await expect(cli([invalid], "")).resolves.toEqual(
      failure(
        1,
        `${invalid} is not valid UTF-8; convert it to UTF-8 and try again`,
      ),
    );
  });

  // stdin is never closed here, so reading it would hang the test.
  it("exits without waiting for stdin on --help", async () => {
    await expect(cli(["--help"])).resolves.toEqual({
      code: 0,
      stdout: USAGE,
      stderr: "",
    });
  });

  it("exits without waiting for stdin on a bad delimiter", async () => {
    const result = await cli(["--delimiter=;;"]);

    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
  });

  const rows = 100_000;
  const large = `id,name\n${"1,abcdefghij\n".repeat(rows)}`;

  it("writes more than 1 MB through a pipe completely", async () => {
    const result = await cli([], large);
    const expected = `${JSON.stringify(
      Array.from({ length: rows }, () => ({ id: "1", name: "abcdefghij" })),
    )}\n`;

    expect(expected.length).toBeGreaterThan(1024 * 1024);
    expect(result.code).toBe(0);
    expect(result.stdout === expected).toBe(true);
  });

  it("exits 0 with no stack trace when the pipe closes early", async () => {
    const path = await tempFile("large.csv", large);
    const { child, exit } = start([bin, path]);
    child.stdout!.once("data", () => child.stdout!.destroy());

    const [code, stderr] = await Promise.all([exit, text(child.stderr!)]);

    expect(stderr).toBe("");
    expect(code).toBe(0);
  });

  // /dev/full (Linux) fails every write with ENOSPC.
  it.skipIf(!existsSync("/dev/full"))(
    "exits 1 with a message when stdout cannot be written",
    async () => {
      const full = await open("/dev/full", "w");
      try {
        const { child, exit } = start(
          [bin, "--help"],
          ["ignore", full.fd, "pipe"],
        );
        const [code, stderr] = await Promise.all([exit, text(child.stderr!)]);

        expect(code).toBe(1);
        expect(stderr).toMatch(/^csv2json: cannot write output: .*ENOSPC.*\n$/);
      } finally {
        await full.close();
      }
    },
  );
});

describe("package", () => {
  it("can be imported by its own name after a build", async () => {
    const script =
      'import { parseCsv } from "csv2json"; console.log(JSON.stringify(parseCsv("a\\n1\\n")));';
    const { child, exit } = start(["--input-type=module", "-e", script]);

    const [code, stdout] = await Promise.all([exit, text(child.stdout!)]);

    expect(code).toBe(0);
    expect(stdout).toBe('[{"a":"1"}]\n');
  });

  it("stays private, unlicensed and free of runtime dependencies", async () => {
    const manifest = JSON.parse(
      await readFile(join(root, "package.json"), "utf8"),
    ) as Record<string, unknown>;

    expect(manifest.private).toBe(true);
    expect(manifest.dependencies ?? {}).toEqual({});
    expect(manifest).not.toHaveProperty("license");
    expect(
      (await readdir(root)).filter((name) => /^licen[cs]e/i.test(name)),
    ).toEqual([]);
  });
});
