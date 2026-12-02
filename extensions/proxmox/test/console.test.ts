import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { TERMINAL_SIGN_IN_REFUSED, type Client, type DisplaySession, type TerminalSession } from 'pve-client';
import { consoleStream } from '../src/console';
import { ProxmoxConnection, TOKEN_TERMINAL_REFUSED } from '../src/ProxmoxProvider';

class Session extends EventEmitter {
	write = vi.fn((_data: string | Buffer) => true);
	close = vi.fn(() => this.emit('close'));
}

function fixture(config: Record<string, unknown> = { serial0: 'socket' }, token = true) {
	const session = new Session();
	const open = vi.fn(async (_options?: object) => { setTimeout(() => session.emit('ready'), 0); return session; });
	const display = { open, ticket: { ticket: 'ephemeral-ticket' } };
	const helpers = { display: vi.fn((_id: number, _options?: object) => display), terminal: vi.fn((_id: number, _options?: object) => ({ open })) };
	const client = { helpers, tokenAuthorizationHeader: () => token ? 'PVEAPIToken=user@pve!vscode=secret' : undefined, api: { nodes: { get: () => ({ qemu: { vmid: () => ({ config: { get: async () => config } }) } }) } }, events: { stopListening() {} } } as unknown as Client;
	const connection = new ProxmoxConnection(client, 'https://pve.test:8006', async () => {}, () => {}, true);
	return { connection, session, open, helpers };
}

describe('Proxmox console transport', () => {
	it('relays binary VNC bytes and closes the helper', () => {
		const session = new Session();
		const console = consoleStream(session as unknown as DisplaySession, false);
		const data = Buffer.from([0, 255, 128]);
		session.emit('data', data);
		expect(console.stream.read()).toEqual(data);
		console.stream.write(data);
		expect(session.write).toHaveBeenCalledWith(data);
		console.dispose();
		expect(session.close).toHaveBeenCalledOnce();
	});
	it('preserves UTF-8 split across serial writes', () => {
		const session = new Session();
		const console = consoleStream(session as unknown as TerminalSession, true);
		const text = Buffer.from('€');
		console.stream.write(text.subarray(0, 1));
		console.stream.write(text.subarray(1));
		expect(session.write.mock.calls.map(([chunk]) => chunk).join('')).toBe('€');
		console.dispose();
	});
	it('provides the VNC ticket and honors certificate verification', async () => {
		const { connection, open, helpers } = fixture();
		const console = await connection.openConsole('pve', '100', 'vnc');
		expect(helpers.display).toHaveBeenCalledWith(100, { location: { node: 'pve', type: 'qemu' } });
		expect(console.credentials).toEqual({ password: 'ephemeral-ticket' });
		expect(open).toHaveBeenCalledWith({ rejectUnauthorized: true });
		console.dispose();
		await connection.openConsole('pve', '100', 'vnc');
		expect(open).toHaveBeenCalledTimes(2);
		connection.dispose();
	});
	it('opens the serial terminal on the port vga names, and rejects missing serial sockets', async () => {
		const { connection, helpers, open } = fixture({ vga: 'serial1', serial0: 'socket', serial1: 'socket' });
		const console = await connection.openConsole('pve', '100', 'serial');
		expect(console.credentials).toBeUndefined();
		expect(helpers.terminal).toHaveBeenCalledWith(100, { location: { node: 'pve', type: 'qemu' }, serial: 'serial1' });
		expect(open).toHaveBeenCalledWith({ rejectUnauthorized: true, reconnect: false });
		connection.dispose();
		const missing = fixture({ serial0: '' });
		await expect(missing.connection.openConsole('pve', '100', 'serial')).rejects.toThrow('serial socket');
	});
	it('explains a terminal sign-in termproxy refuses: the version for a token, permission for a session', async () => {
		for (const token of [true, false]) {
			const { connection, session, open } = fixture(undefined, token);
			open.mockImplementationOnce(async () => {
				setTimeout(() => { session.emit('error', new Error(TERMINAL_SIGN_IN_REFUSED)); session.emit('close'); }, 0);
				return session;
			});
			const opened = connection.openConsole('pve', '100', 'serial');
			await expect(opened).rejects.toMatchObject({ code: 'permission', message: token ? TOKEN_TERMINAL_REFUSED : expect.stringContaining('VM.Console permission') });
			connection.dispose();
		}
	});
	it('reports handshake failures and releases failed sessions', async () => {
		const { connection, session, open } = fixture();
		open.mockImplementationOnce(async () => { setTimeout(() => session.emit('error', new Error('denied')), 0); return session; });
		const promise = connection.openConsole('pve', '100', 'vnc');
		await expect(promise).rejects.toThrow();
		connection.dispose();
	});
});
