import "server-only";
import { connect } from "node:net";

/**
 * Virus check for uploaded files. It speaks the ClamAV daemon protocol
 * (INSTREAM) over TCP, so the file never leaves your server.
 *
 * CLAMAV_HOST unset  -> uploads are not scanned. A warning is logged once.
 * CLAMAV_HOST set     -> every upload must pass the scan. If the scanner is
 *                        down or slow, the upload is refused. A broken
 *                        scanner must not become an open door.
 */
export type ScanResult = "clean" | "infected" | "skipped";

const CHUNK_BYTES = 64 * 1024;
const TIMEOUT_MS = 30_000;
let warnedMissingScanner = false;

function scannerHost(): string {
  return (process.env.CLAMAV_HOST || "").trim();
}

function scannerPort(): number {
  const port = Number(process.env.CLAMAV_PORT || "");
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 3310;
}

export function virusScanConfigured(): boolean {
  return scannerHost().length > 0;
}

/** Send one buffer to clamd. Resolves with its reply, for example "stream: OK". */
function clamdScan(buffer: Buffer): Promise<string> {
  const host = scannerHost();
  const port = scannerPort();

  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    let reply = "";
    let settled = false;

    const finish = (error: Error | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(reply.trim());
    };

    socket.setTimeout(TIMEOUT_MS, () => finish(new Error("Virus scan timed out.")));
    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish(new Error("Virus scanner closed the connection early.")));

    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let offset = 0; offset < buffer.length; offset += CHUNK_BYTES) {
        const slice = buffer.subarray(offset, offset + CHUNK_BYTES);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(slice.length, 0);
        socket.write(size);
        socket.write(slice);
      }
      // A zero-length chunk tells clamd the stream is complete.
      socket.write(Buffer.alloc(4));
    });

    socket.on("data", (chunk) => {
      reply += chunk.toString("utf8");
      if (reply.includes("\0")) finish(null);
    });

    socket.on("end", () => finish(null));
  });
}

export async function scanBuffer(buffer: Buffer): Promise<ScanResult> {
  if (!virusScanConfigured()) {
    if (!warnedMissingScanner) {
      warnedMissingScanner = true;
      console.warn("[virus-scan] CLAMAV_HOST is not set. Uploads are not scanned for viruses.");
    }
    return "skipped";
  }

  const reply = await clamdScan(buffer);
  if (/FOUND/i.test(reply)) return "infected";
  if (/\bOK\b/i.test(reply)) return "clean";
  throw new Error(`Unexpected virus scanner reply: ${reply || "(empty)"}`);
}
