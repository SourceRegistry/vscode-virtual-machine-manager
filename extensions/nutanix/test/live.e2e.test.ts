// Read-only check against a real Prism Central. Opt-in, never changes anything (the console check only reads the
// VNC proxy's greeting and closes before any input reaches the VM):
//   VMM_E2E_NUTANIX=1 VMM_E2E_NUTANIX_URL=https://pc:9440 VMM_E2E_NUTANIX_API_KEY=… npx vitest run extensions/nutanix/test/live.e2e.test.ts
// or VMM_E2E_NUTANIX_USER / VMM_E2E_NUTANIX_PASSWORD instead of the API key; VMM_E2E_NUTANIX_INSECURE=1 for a self-signed certificate.
// Behind a web sign-in (Nutanix Test Drive): VMM_E2E_NUTANIX_COOKIE='name=value; …' from the signed-in browser, with or
// without Prism credentials.
import { Agent } from 'node:https';
import { afterAll, describe, expect, it } from 'vitest';
import { NutanixClient, nutanixFetch, type Credentials } from '../src/client';
import { NutanixConnection } from '../src/NutanixProvider';
import { offeredSecurityTypes, unsupportedSignIn } from '../../../src/lib/client/console/rfbSecurity';

const env = process.env;
const enabled = env.VMM_E2E_NUTANIX === '1' && !!env.VMM_E2E_NUTANIX_URL;

describe.skipIf(!enabled)('Nutanix against a live Prism (read-only)', () => {
	let connection: NutanixConnection | undefined;
	const verifyTls = env.VMM_E2E_NUTANIX_INSECURE !== '1';
	const agent = new Agent({ rejectUnauthorized: verifyTls, keepAlive: true });
	const cookie = env.VMM_E2E_NUTANIX_COOKIE;
	const credentials: Credentials = env.VMM_E2E_NUTANIX_API_KEY
		? { apiKey: env.VMM_E2E_NUTANIX_API_KEY, cookie }
		: env.VMM_E2E_NUTANIX_USER ? { username: env.VMM_E2E_NUTANIX_USER, password: env.VMM_E2E_NUTANIX_PASSWORD ?? '', cookie } : { none: true, cookie };
	afterAll(() => { connection?.dispose(); agent.destroy(); });

	it('signs in and lists the clusters', { timeout: 60_000 }, async () => {
		const origin = new URL(env.VMM_E2E_NUTANIX_URL!).origin;
		console.log('signing in to', origin, 'with', Object.keys(credentials).filter((k) => (credentials as Record<string, unknown>)[k] !== undefined).join(' + '));
		connection = new NutanixConnection(new NutanixClient(origin, credentials, nutanixFetch(agent, verifyTls)), verifyTls, async () => undefined);
		const nodes = await connection.listNodes();
		console.log('nodes', nodes.map((n) => ({ name: n.name, status: n.status, cpus: n.cpus, memoryMB: n.memoryMB, facts: n.facts })));
		expect(nodes.length).toBeGreaterThan(0);
	});

	it('lists VMs and reads one VM in every way the extension does', { timeout: 120_000 }, async () => {
		const nodes = await connection!.listNodes();
		const all = (await Promise.all(nodes.map(async (n) => (await connection!.listVms(n.id)).map((vm) => ({ node: n.id, vm }))))).flat();
		console.log('vms', all.length, all.slice(0, 10).map(({ vm }) => ({ name: vm.name, state: vm.state, cpus: vm.cpus, memoryMB: vm.memoryMB, ips: vm.ipAddresses })));
		const pick = all.find(({ vm }) => vm.state === 'running') ?? all[0];
		if (!pick) return;
		const details = await connection!.getVmDetails(pick.node, pick.vm.id);
		console.log('details of', pick.vm.name, JSON.stringify(details, null, 1));
		expect(details.disks.length + details.nics.length).toBeGreaterThan(0);
		console.log('config', (await connection!.getVmConfig(pick.node, pick.vm.id)).values);
		console.log('stats', await connection!.getVmStats(pick.node, pick.vm.id));
		console.log('recovery points', await connection!.listSnapshots(pick.node, pick.vm.id).catch((error: Error) => `failed: ${error.message}`));
		const schema = await connection!.getCreateSchema(pick.node);
		console.log('create choices', schema.filter((f) => f.options).map((f) => ({ key: f.key, options: f.options!.map((o) => o.label) })));
	});

	it('opens the display console of a running VM and reads the VNC greeting', { timeout: 120_000 }, async () => {
		const nodes = await connection!.listNodes();
		const all = (await Promise.all(nodes.map(async (n) => (await connection!.listVms(n.id)).map((vm) => ({ node: n.id, vm }))))).flat();
		const pick = all.find(({ vm }) => vm.state === 'running' && vm.consoles?.includes('vnc'));
		console.log('consoles', all.slice(0, 10).map(({ vm }) => ({ name: vm.name, state: vm.state, consoles: vm.consoles, note: vm.displayNote })));
		if (!pick) { console.log('no running VM with a display: console not checked'); return; }
		console.log('console of', pick.vm.name, 'on', pick.node);
		const opened = await connection!.openConsole(pick.node, pick.vm.id, 'vnc');
		try {
			// The server speaks first: its version line. Answering with the same version (a handshake step, not
			// input to the VM) makes it list its sign-in types. Then close.
			const received: Buffer[] = [];
			const greeting = await new Promise<{ version: string; types: number[] | undefined }>((resolve, reject) => {
				const timer = setTimeout(() => resolve({ version: Buffer.concat(received).subarray(0, 12).toString('latin1'), types: undefined }), 15_000);
				let answered = false;
				opened.stream.on('error', (error: Error) => { clearTimeout(timer); reject(error); });
				opened.stream.on('data', (chunk: Buffer) => {
					received.push(chunk);
					const bytes = Buffer.concat(received);
					if (!answered && bytes.length >= 12) { answered = true; opened.stream.write(bytes.subarray(0, 12)); }
					const types = offeredSecurityTypes(new Uint8Array(bytes));
					if (types !== undefined) { clearTimeout(timer); resolve({ version: bytes.subarray(0, 12).toString('latin1'), types }); }
				});
			});
			console.log('VNC greeting', JSON.stringify(greeting.version), 'sign-in types', greeting.types, unsupportedSignIn(greeting.types ?? []) ?? '(noVNC can sign in)');
			expect(greeting.version).toMatch(/^RFB \d{3}\.\d{3}\n$/);
			expect(greeting.types?.length).toBeGreaterThan(0);
		} finally {
			opened.dispose();
		}
	});
});
