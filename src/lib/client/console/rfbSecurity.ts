/**
 * Reads which sign-in a VNC server offers from the first bytes it sends, so that a session noVNC
 * drops before it connects can say why. noVNC itself only logs "Unsupported security types".
 */

/** Security types noVNC signs in with (VeNCrypt, 19, only with its Plain subtype: left out, see below). */
const SIGNED_IN_BY_NOVNC = new Set([1, 2, 6, 16, 22, 30, 113]);
const VENCRYPT = 19;
const SASL = 20;

/**
 * The security types in the server's first bytes: its version line, then (RFB 3.7+) a count and the
 * types, or (RFB 3.3) the one type it chose. `undefined` while more bytes are needed; `[]` when the
 * server refused (count 0) or does not speak RFB.
 */
export function offeredSecurityTypes(bytes: Uint8Array): number[] | undefined {
	if (bytes.length < 12) return undefined;
	const version = /^RFB (\d{3})\.(\d{3})\n$/.exec(String.fromCharCode(...bytes.subarray(0, 12)));
	if (!version) return [];
	if (Number(version[1]) === 3 && Number(version[2]) < 7) {
		if (bytes.length < 16) return undefined;
		const type = new DataView(bytes.buffer, bytes.byteOffset + 12, 4).getUint32(0);
		return type ? [type] : [];
	}
	if (bytes.length < 13) return undefined;
	const count = bytes[12]!;
	if (bytes.length < 13 + count) return undefined;
	return [...bytes.subarray(13, 13 + count)];
}

/**
 * The sign-in noVNC cannot do, when none of the offered types is one it can, e.g. "SASL sign-in".
 * VeNCrypt counts as TLS: noVNC only takes its Plain subtype, which QEMU (libvirt) never offers.
 */
export function unsupportedSignIn(types: readonly number[]): string | undefined {
	if (!types.length || types.some((t) => SIGNED_IN_BY_NOVNC.has(t))) return undefined;
	if (types.includes(SASL)) return 'SASL sign-in';
	if (types.includes(VENCRYPT)) return 'TLS (VeNCrypt)';
	return `a sign-in it does not know (security type${types.length === 1 ? '' : 's'} ${types.join(', ')})`;
}

/** Collects the server's first bytes until the offered types are known. */
export class SecuritySniffer {
	private buffer = new Uint8Array(0);
	types: number[] | undefined;

	push(chunk: Uint8Array): void {
		if (this.types || this.buffer.length > 300) return;
		const next = new Uint8Array(this.buffer.length + chunk.length);
		next.set(this.buffer);
		next.set(chunk, this.buffer.length);
		this.buffer = next;
		this.types = offeredSecurityTypes(next);
	}
}
