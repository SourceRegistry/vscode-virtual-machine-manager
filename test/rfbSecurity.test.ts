import { describe, expect, it } from 'vitest';
import { offeredSecurityTypes, SecuritySniffer, unsupportedSignIn } from '../src/lib/client/console/rfbSecurity';

const bytes = (text: string, ...rest: number[]) => new Uint8Array([...Buffer.from(text, 'latin1'), ...rest]);

describe('RFB security offer', () => {
	it('reads the types of RFB 3.7+ and the chosen type of RFB 3.3', () => {
		expect(offeredSecurityTypes(bytes('RFB 003.008\n', 2, 20, 19))).toEqual([20, 19]);
		expect(offeredSecurityTypes(bytes('RFB 003.008\n', 1, 2))).toEqual([2]);
		expect(offeredSecurityTypes(bytes('RFB 003.003\n', 0, 0, 0, 2))).toEqual([2]);
		// refused (count 0, or 3.3 type 0) and not RFB at all
		expect(offeredSecurityTypes(bytes('RFB 003.008\n', 0))).toEqual([]);
		expect(offeredSecurityTypes(bytes('RFB 003.003\n', 0, 0, 0, 0))).toEqual([]);
		expect(offeredSecurityTypes(bytes('HTTP/1.1 400'))).toEqual([]);
	});

	it('waits for more bytes, across chunks', () => {
		expect(offeredSecurityTypes(bytes('RFB 003.0'))).toBeUndefined();
		expect(offeredSecurityTypes(bytes('RFB 003.008\n'))).toBeUndefined();
		expect(offeredSecurityTypes(bytes('RFB 003.008\n', 2, 20))).toBeUndefined();
		const sniffer = new SecuritySniffer();
		sniffer.push(bytes('RFB 003.00'));
		sniffer.push(bytes('8\n'));
		expect(sniffer.types).toBeUndefined();
		sniffer.push(new Uint8Array([1, 20, 0, 0]));
		expect(sniffer.types).toEqual([20]);
	});

	it('names the sign-ins noVNC cannot do, and only those', () => {
		expect(unsupportedSignIn([20])).toBe('SASL sign-in');
		expect(unsupportedSignIn([19])).toBe('TLS (VeNCrypt)');
		expect(unsupportedSignIn([19, 20])).toBe('SASL sign-in');
		expect(unsupportedSignIn([99])).toBe('a sign-in it does not know (security type 99)');
		expect(unsupportedSignIn([1])).toBeUndefined();
		expect(unsupportedSignIn([19, 2])).toBeUndefined();
		expect(unsupportedSignIn([])).toBeUndefined();
	});
});
