/**
 * Read at most `cap` bytes of a child-process stream as text. The rest is still
 * drained (so the child never blocks on a full pipe) but dropped, so a runaway
 * child cannot grow the daemon's memory.
 */
export async function readCapped(stream: ReadableStream<Uint8Array>, cap: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    if (size < cap) {
      const part = chunk.subarray(0, cap - size);
      chunks.push(part);
      size += part.length;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}
