import { readFile } from "node:fs/promises";

/** Input could not be read or decoded. The message is ready to show to a user. */
export class InputError extends Error {
  override name = "InputError";
}

const FRIENDLY_REASONS = new Map([
  ["ENOENT", "no such file or directory"],
  ["EACCES", "permission denied"],
  ["EISDIR", "is a directory"],
]);

/** Reads all of `file`, or of `stdin` when `file` is undefined, as strict UTF-8. */
export async function readInput(
  file: string | undefined,
  stdin: AsyncIterable<Uint8Array>,
): Promise<string> {
  const source = file ?? "<stdin>";

  let bytes: Uint8Array;
  try {
    bytes = file === undefined ? await collect(stdin) : await readFile(file);
  } catch (error) {
    throw readFailure(source, error);
  }

  try {
    // ignoreBOM keeps a leading U+FEFF: removing it is the parser's job.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch (error) {
    if (errorCode(error) !== "ERR_ENCODING_INVALID_ENCODED_DATA") {
      throw readFailure(source, error);
    }
    throw new InputError(
      `${source} is not valid UTF-8; convert it to UTF-8 and try again`,
      { cause: error },
    );
  }
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error
    ? String(error.code)
    : undefined;
}

function readFailure(source: string, error: unknown): InputError {
  const reason =
    FRIENDLY_REASONS.get(errorCode(error) ?? "") ??
    (error instanceof Error ? error.message : String(error));
  return new InputError(`cannot read ${source}: ${reason}`, { cause: error });
}
