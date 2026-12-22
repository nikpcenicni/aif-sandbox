import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InputError, readInput } from "../src/input.js";

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "csv2json-input-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function tempFile(name: string, bytes: Uint8Array): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, bytes);
  return path;
}

function stdinOf(...chunks: Uint8Array[]): Readable {
  return Readable.from(chunks, { objectMode: false });
}

function failingStdin(error: Error): Readable {
  return new Readable({
    read() {
      this.destroy(error);
    },
  });
}

async function expectInputError(
  result: Promise<string>,
  message: string,
): Promise<void> {
  const error: unknown = await result.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(InputError);
  expect(error).toHaveProperty("message", message);
}

describe("readInput", () => {
  it("gives the same string for the same bytes from a file and stdin", async () => {
    // Leading BOM and CRLF must reach the parser untouched.
    const text = "\uFEFFid,name\r\n1,Zoë 🎉\r\n";
    const bytes = Buffer.from(text);
    const path = await tempFile("same.csv", bytes);

    await expect(readInput(path, stdinOf())).resolves.toBe(text);
    await expect(readInput(undefined, stdinOf(bytes))).resolves.toBe(text);
  });

  it("resolves empty input to an empty string", async () => {
    const path = await tempFile("empty.csv", new Uint8Array());

    await expect(readInput(path, stdinOf())).resolves.toBe("");
    await expect(readInput(undefined, stdinOf())).resolves.toBe("");
  });

  it("decodes characters split across stdin chunks", async () => {
    const bytes = Buffer.from("a€🎉b");
    const chunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
    // Object mode (the default) keeps every chunk separate.
    const stdin = Readable.from(chunks);

    await expect(readInput(undefined, stdin)).resolves.toBe("a€🎉b");
  });

  it("rejects a missing file, naming the path", async () => {
    const path = join(dir, "missing.csv");

    await expectInputError(
      readInput(path, stdinOf()),
      `cannot read ${path}: no such file or directory`,
    );
  });

  it("rejects a directory, naming the path", async () => {
    await expectInputError(
      readInput(dir, stdinOf()),
      `cannot read ${dir}: is a directory`,
    );
  });

  // root can read a file regardless of its mode
  it.skipIf(process.getuid?.() === 0)(
    "rejects an unreadable file as permission denied",
    async () => {
      const path = await tempFile("locked.csv", Buffer.from("a\n"));
      await chmod(path, 0o000);

      await expectInputError(
        readInput(path, stdinOf()),
        `cannot read ${path}: permission denied`,
      );
    },
  );

  it("maps EACCES to permission denied", async () => {
    const error = Object.assign(new Error("EACCES: nope"), { code: "EACCES" });

    await expectInputError(
      readInput(undefined, failingStdin(error)),
      "cannot read <stdin>: permission denied",
    );
  });

  it("includes the system message for other read errors", async () => {
    await expectInputError(
      readInput(undefined, failingStdin(new Error("stream broke"))),
      "cannot read <stdin>: stream broke",
    );
  });

  it.each([
    ["an invalid byte", [0x61, 0xff, 0x62]],
    ["a truncated character", [0x61, 0xe2, 0x82]],
  ])("rejects %s, naming the source", async (_, values) => {
    const bytes = Uint8Array.from(values);
    const path = await tempFile("invalid.csv", bytes);
    const advice = "is not valid UTF-8; convert it to UTF-8 and try again";

    await expectInputError(readInput(path, stdinOf()), `${path} ${advice}`);
    await expectInputError(
      readInput(undefined, stdinOf(bytes)),
      `<stdin> ${advice}`,
    );
  });
});
