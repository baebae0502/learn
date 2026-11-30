/** Boxes for tests that write ISO-BMFF files byte by byte: the sniff reads the real layout, so the test builds it. */

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};

/** A box with a 32-bit size. `size` overrides the written size, for a box that lies about its length. */
export function box(type: string, body: Buffer = Buffer.alloc(0), size = 8 + body.length): Buffer {
  return Buffer.concat([u32(size), Buffer.from(type, 'latin1'), body]);
}

/** A box with the 64-bit size form (size32 = 1); `size` overrides the written size. */
export function box64(type: string, body: Buffer = Buffer.alloc(0), size = 16 + body.length): Buffer {
  const big = Buffer.alloc(8);
  big.writeBigUInt64BE(BigInt(size));
  return Buffer.concat([u32(1), Buffer.from(type, 'latin1'), big, body]);
}

/** An `ftyp` box with a major brand, a minor version and compatible brands (four characters each). */
export function ftyp(major: string, compatible: readonly string[] = []): Buffer {
  for (const b of [major, ...compatible]) if (b.length !== 4) throw new Error(`brand "${b}" is not four characters`);
  return box('ftyp', Buffer.concat([Buffer.from(major, 'latin1'), u32(0x200), ...compatible.map((b) => Buffer.from(b, 'latin1'))]));
}

/** An `hdlr` box: version and flags, pre_defined, the handler type, then the reserved words and an empty name. */
export function hdlr(handler: string): Buffer {
  return box('hdlr', Buffer.concat([u32(0), u32(0), Buffer.from(handler, 'latin1'), Buffer.alloc(13)]));
}

/** A `moov` with one `trak/mdia/hdlr` per handler type ("vide", "soun", ...). */
export function moovWith(handlers: readonly string[]): Buffer {
  return box('moov', Buffer.concat(handlers.map((h) => box('trak', box('mdia', hdlr(h))))));
}
