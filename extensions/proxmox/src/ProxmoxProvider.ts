import { Agent } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, TERMINAL_SIGN_IN_REFUSED, type PveSession } from 'pve-client';
import { consoleStream } from './console';
import { proxmoxFetch } from './transport';
import { agentAddresses, allAddresses, containerAddresses, diskDevices, hostDevices, mergeAddresses, nicDevices } from './inventory';
import { OPENID_TIMEOUT_MS, openIdLogin, qualifiedUser, type SessionStore, type SessionUi } from './session';

import { ProviderError, validateValues, type Capabilities, type ClusterConfig, type ProviderContext, type ClusterConnection, type ConsoleKind, type ConsoleStream, type DeleteOptions, type FieldSchema, type FieldValues, type HypervisorProvider, type PowerAction, type Snapshot, type VmDetails, type SecretBag, type VmInfo } from '@vmm/sdk';

/** Whether the VM has a graphical display: `vga` is `serialN` (terminal as display) or `none` otherwise absent. */
export function hasDisplay(config: object): boolean {
	const vga = String((config as Record<string, unknown>).vga ?? '').split(',')[0]!.trim();
	return !/^(serial[0-3]|none)$/.test(vga);
}

/**
 * Consoles to offer for a guest. The resources endpoint says whether it is a container (a terminal
 * only). A QEMU VM gets its display when it has one, and the serial terminal whenever a serial socket
 * device exists (without one there is nothing to connect to). `config` undefined = unknown.
 */
export function proxmoxConsoles(container: boolean, config: object | undefined): ConsoleKind[] {
	if (container) return ['serial'];
	if (!config) return ['vnc'];
	return [...(hasDisplay(config) ? ['vnc' as const] : []), ...(serialDevice(config) ? ['serial' as const] : [])];
}

const SERIAL_PORTS = ['serial0', 'serial1', 'serial2', 'serial3'] as const;

/**
 * The serial port the terminal attaches to, as Proxmox picks it: the one `vga: serialN` names when it
 * is a socket, else the first socket port. Undefined without a socket port.
 */
export function serialDevice(config: object): typeof SERIAL_PORTS[number] | undefined {
	const values = config as Record<string, unknown>;
	const named = String(values.vga ?? '').split(',')[0]!.trim();
	const isSocket = (key: string) => values[key] === 'socket';
	return SERIAL_PORTS.find((key) => key === named && isSocket(key)) ?? SERIAL_PORTS.find(isSocket);
}

/**
 * termproxy closed a token's terminal before it opened. Proxmox verifies token-owned terminal tickets
 * only since qemu-server 9.1.7 / pve-container 6.1.3 (termproxy `--vncticket-endpoint`); older nodes
 * check the ticket as a password, which a token never passes.
 */
export const TOKEN_TERMINAL_REFUSED = 'Proxmox refused the terminal for this API token. Check its VM.Console permission (with privilege separation, on the token too). Terminals with an API token need qemu-server 9.1.7 / pve-container 6.1.3 or newer on the node; on older Proxmox VE, sign in with a user name and password instead.';

/** A VM's `memory` is a property string since Proxmox VE 9 (`[current=]<MiB>`), a container's a number. */
export function memoryMiB(memory: unknown): number | undefined {
	const value = Number(String(memory ?? '').split(',')[0]!.replace(/^current=/, ''));
	return memory === undefined || memory === null || memory === '' || !Number.isFinite(value) ? undefined : value;
}

/** Why a VM offers no console at all, for the dashboard. Undefined when it has one (or for a container). */
export function noConsoleNote(container: boolean, config: object | undefined): string | undefined {
	if (container || !config || proxmoxConsoles(false, config).length) return undefined;
	const vga = String((config as Record<string, unknown>).vga ?? '').split(',')[0]!.trim();
	return vga === 'none'
		? 'No display (vga: none) and no serial socket port: add a serial port in Proxmox Hardware for a terminal.'
		: `The display is ${vga}, but there is no serial socket port: add ${vga} as a serial port (socket) in Proxmox Hardware.`;
}

/** MAC addresses from `net0..netN` (`virtio=BC:24:..,bridge=..` for a VM, `hwaddr=..` for a container). */
export function macAddresses(config: object | undefined): string[] {
	if (!config) return [];
	return Object.entries(config as Record<string, unknown>)
		.filter(([key]) => /^net\d+$/.test(key))
		.flatMap(([, value]) => /\b((?:[0-9a-f]{2}:){5}[0-9a-f]{2})\b/i.exec(String(value))?.[1] ?? [])
		.map((mac) => mac.toUpperCase());
}

const schema: FieldSchema[] = [
	{ key: 'name', label: 'Name', type: 'text', required: true },
	{ key: 'cores', label: 'CPU cores', type: 'number', default: 2, min: 1, max: 128, required: true },
	{ key: 'memory', label: 'Memory', type: 'number', default: 2048, min: 16, unit: 'MB', required: true },
	{ key: 'description', label: 'Description', type: 'textarea' },
	{ key: 'onboot', label: 'Start at boot', type: 'checkbox', default: false }
];

export type AuthMethod = 'token' | 'password' | 'openid';

export type ConnectionOptions = { baseUrl: string; verifyTls: boolean } & (
	| { method: 'token'; apiToken: string }
	| { method: 'password'; username: string; password?: string }
	| { method: 'openid'; realm: string; port: number }
);

export function connectionOptions(cluster: ClusterConfig, secrets: SecretBag): ConnectionOptions {
	let url: URL;
	try { url = new URL(String(cluster.config.endpoint)); } catch { throw new ProviderError('Enter a valid Proxmox HTTPS URL.', 'invalid'); }
	if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new ProviderError('Use an HTTPS origin such as https://pve.example.com:8006.', 'invalid');
	const common = { baseUrl: url.origin, verifyTls: cluster.config.verifyTls !== false };
	const method = String(cluster.config.authMethod ?? 'token');
	if (method === 'password') {
		const name = String(cluster.config.username ?? '').trim();
		if (!name || /\s/.test(name)) throw new ProviderError('Provide a user name, for example root or alice@pve.', 'invalid');
		if (secrets.password && /[\r\n]/.test(secrets.password)) throw new ProviderError('Invalid password.', 'invalid');
		return { ...common, method, username: qualifiedUser(name, String(cluster.config.realm ?? '')), password: cluster.config.rememberPassword === true ? secrets.password || undefined : undefined };
	}
	if (method === 'openid') {
		const realm = String(cluster.config.realm ?? '').trim();
		const port = Number(cluster.config.oidcPort ?? 8189);
		if (!/^[\w.-]+$/.test(realm)) throw new ProviderError('Provide the name of the OpenID realm.', 'invalid');
		if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new ProviderError('The OpenID callback port must be between 1024 and 65535.', 'invalid');
		return { ...common, method, realm, port };
	}
	if (method !== 'token') throw new ProviderError('Unknown sign-in method.', 'invalid');
	const tokenId = String(cluster.config.tokenId ?? '');
	if (!/^[^\s!=]+@[^\s!=]+![^\s=]+$/.test(tokenId) || !secrets.tokenSecret || /[\r\n]/.test(secrets.tokenSecret)) throw new ProviderError('Provide a token ID (user@realm!token) and secret.', 'invalid');
	return { ...common, method, apiToken: `${tokenId}=${secrets.tokenSecret}` };
}

/** Everything the provider needs from VS Code. */
export interface ProxmoxHost extends SessionUi {
	store: SessionStore;
}

export class ProxmoxProvider implements HypervisorProvider {
	readonly id = 'proxmox';
	readonly displayName = 'Proxmox VE';
	readonly icon = 'server-environment';
	readonly connectionSchema: FieldSchema[] = [
		{ key: 'endpoint', label: 'Proxmox URL', type: 'text', required: true, placeholder: 'https://pve.example.com:8006' },
		{ key: 'authMethod', label: 'Sign in with', type: 'select', default: 'token', required: true, options: [{ value: 'token', label: 'API token' }, { value: 'password', label: 'User name and password (session)' }, { value: 'openid', label: 'OpenID Connect (browser)' }], description: 'Sessions last two hours, are renewed automatically and are discarded when VS Code closes.' },
		{ key: 'tokenId', showWhen: { key: 'authMethod', default: 'token', equals: 'token' }, label: 'API token ID', type: 'text', placeholder: 'user@pve!vscode', group: 'API token' },
		{ key: 'tokenSecret', showWhen: { key: 'authMethod', default: 'token', equals: 'token' }, label: 'API token secret', type: 'password', secret: true, group: 'API token' },
		{ key: 'username', showWhen: { key: 'authMethod', default: 'token', equals: 'password' }, label: 'User name', type: 'text', placeholder: 'root or alice@ldap', description: 'Add @realm, or set the realm below.', group: 'Session' },
		{ key: 'realm', showWhen: { key: 'authMethod', default: 'token', equals: ['password', 'openid'] }, label: 'Realm', type: 'text', placeholder: 'pam', description: 'Default pam. For OpenID: the name of the OpenID realm.', group: 'Session' },
		{ key: 'rememberPassword', showWhen: { key: 'authMethod', default: 'token', equals: 'password' }, label: 'Remember password', type: 'checkbox', default: false, description: 'Off: you are asked for the password at every sign-in. On: it is kept in the OS keychain.', group: 'Session' },
		{ key: 'password', showWhen: { key: 'rememberPassword', equals: true }, label: 'Password', type: 'password', secret: true, description: 'A two-factor code is always asked.', group: 'Session' },
		{ key: 'oidcPort', showWhen: { key: 'authMethod', default: 'token', equals: 'openid' }, label: 'OpenID callback port', type: 'number', default: 8189, min: 1024, max: 65535, description: 'The identity provider must allow http://localhost:<port>/ as redirect.', group: 'Session' },
		{ key: 'verifyTls', label: 'Verify TLS certificate', type: 'checkbox', default: true, description: 'Disable only for a trusted server with a self-signed certificate.' }
	];
	constructor(private readonly host: ProxmoxHost) {}
	/** Clusters the user signed out of: the next sign-in asks for everything again, saved password included. */
	private readonly askAgain = new Set<string>();
	async connect(cluster: ClusterConfig, secrets: SecretBag, context?: ProviderContext): Promise<ProxmoxConnection> {
		let options = connectionOptions(cluster, secrets);
		// An automatic connect (opening the view) must never prompt or open a browser: report that sign-in is needed.
		const needsUser = async (): Promise<never> => { throw new ProviderError('Sign in required.', 'authRequired'); };
		const ui: SessionUi = context?.interactive === false ? { prompt: needsUser, openUrl: needsUser } : this.host;
		const again = this.askAgain.has(cluster.id) && options.method !== 'token';
		if (again && options.method === 'password') {
			const entered = await ui.prompt({ title: 'Proxmox sign-in', prompt: 'User name (add @realm for another realm)', value: options.username });
			if (!entered?.trim()) throw new ProviderError('Sign-in cancelled.', 'permission');
			options = { ...options, username: qualifiedUser(entered.trim(), String(cluster.config.realm ?? '')), password: undefined };
		}
		const agent = new Agent({ rejectUnauthorized: options.verifyTls, timeout: 30_000 });
		const transport = proxmoxFetch(agent, options.verifyTls);
		const open = (client: Client) => new ProxmoxConnection(client, options.baseUrl, (url) => this.host.openUrl(url), () => agent.destroy(), options.verifyTls, options.method === 'token' ? undefined : async () => { await this.host.store.remove(cluster.id); this.askAgain.add(cluster.id); });
		const base = { baseUrl: options.baseUrl, agent, fetch: transport };
		try {
			if (options.method === 'token') {
				const connection = open(new Client({ ...base, apiToken: options.apiToken }));
				try { await connection.listNodes(); return connection; } catch (error) { connection.dispose(); throw error; }
			}
			const stored = await this.host.store.get(cluster.id, options.baseUrl, options.method === 'password' ? options.username : undefined);
			for (const reuse of stored ? [true, false] : [false]) {
				// The password (if any) is only used for the login; the working client holds just the ticket.
				const session = reuse ? stored! : await this.login(options, again, context?.signal, ui, base);
				const client = new Client({ ...base, session });
				client.onSession((next) => void this.host.store.set(cluster.id, options.baseUrl, next).catch(() => {}));
				const connection = open(client);
				try {
					await connection.listNodes();
					await this.host.store.set(cluster.id, options.baseUrl, client.session ?? session);
					this.askAgain.delete(cluster.id);
					return connection;
				} catch (error) {
					connection.dispose();
					if (!reuse) throw error;
					await this.host.store.remove(cluster.id);
				}
			}
			throw new ProviderError('Could not sign in to Proxmox.', 'permission');
		} catch (error) { agent.destroy(); throw error; }
	}
	private async login(options: Extract<ConnectionOptions, { method: 'password' | 'openid' }>, again: boolean, signal: AbortSignal | undefined, ui: SessionUi, base: { baseUrl: string; agent: Agent; fetch: typeof fetch }): Promise<PveSession> {
		// Do not even start the callback listener or ask Proxmox for the identity provider's address.
		if (options.method === 'openid' && ui !== this.host) throw new ProviderError('Sign in required.', 'authRequired');
		if (options.method === 'openid') return openIdLogin(base.fetch, options.baseUrl, options.realm, options.port, ui, AbortSignal.any([AbortSignal.timeout(OPENID_TIMEOUT_MS), ...(signal ? [signal] : [])]), again);
		const password = options.password ?? await ui.prompt({ title: `Proxmox sign-in for ${options.username}`, prompt: 'Password', password: true });
		if (!password) throw new ProviderError('Sign-in cancelled.', 'permission');
		const client = new Client({
			...base, username: options.username, password,
			tfa: async (challenge) => ui.prompt({ title: `Proxmox sign-in for ${challenge.username}`, prompt: 'Two-factor code (authenticator app, or a recovery key)', placeholder: '123456' })
		});
		try { await client.login(); } catch (error) {
			if (/HTTP (401|403)/.test(String(error))) throw new ProviderError('Proxmox rejected the sign-in. Check the user name, realm, password and authentication code.', 'permission');
			throw error;
		}
		return client.session!;
	}
	/** Forgets every stored session. Called when VS Code closes. */
	async endSessions(): Promise<void> { if (!this.host.store.remembers) await this.host.store.clear(); }
	async testConnection(cluster: ClusterConfig, secrets: SecretBag): Promise<void> { (await this.connect(cluster, secrets)).dispose(); }
}

/**
 * The page the Proxmox web UI opens in its console pop-up. It needs the browser to be signed in to
 * Proxmox (it shows the login first otherwise); a `#v1` fragment only selects the guest, it never
 * opens a console.
 */
export function consoleUrl(baseUrl: string, node: string, id: string, container: boolean, display: boolean): string {
	const query: Record<string, string> = container
		? { console: 'lxc', xtermjs: '1', vmid: id, node, cmd: '' }
		: display
			? { console: 'kvm', novnc: '1', vmid: id, node, resize: 'off', cmd: '' }
			: { console: 'kvm', xtermjs: '1', vmid: id, node, cmd: '' };
	return `${baseUrl}/?${new URLSearchParams(query).toString()}`;
}

export class ProxmoxConnection implements ClusterConnection {
	readonly capabilities: Capabilities = { details: true, create: true, edit: true, delete: true, power: ['start', 'shutdown', 'reboot', 'stop', 'reset'] as PowerAction[], consoles: ['vnc', 'serial'] as ConsoleKind[], preview: false, external: true, stats: true, snapshots: true, clone: true, templates: true };
	private readonly abort = new AbortController();
	private readonly consoles = new Set<ConsoleStream>();
	private readonly containers = new Set<string>();
	private isContainer(node: string, id: string): boolean { return this.containers.has(`${node}/${id}`); }
	private container(node: string, id: string) { this.vm(node, id); return this.client.api.nodes.get(node).lxc.id(Number(id)); }
	constructor(private readonly client: Client, private readonly baseUrl: string, private readonly openUrl: (url: string) => PromiseLike<unknown>, private readonly cleanup: () => void = () => {}, private readonly verifyTls = true, private readonly endSession?: () => Promise<void>) {
		this.capabilities = { ...this.capabilities, ...(endSession ? { signOut: true } : {}) };
	}
	private vm(node: string, id: string) {
		if (!/^\d+$/.test(id) || Number(id) < 100) throw new ProviderError('Invalid Proxmox VM ID.', 'invalid');
		return this.client.api.nodes.get(node).qemu.vmid(Number(id));
	}
	private async task(node: string, upid: string, timeoutMs = 120_000): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			this.abort.signal.throwIfAborted();
			const status = await this.client.request('/nodes/{node}/tasks/{upid}/status', 'GET', { $path: { node, upid } }, { signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(30_000)]) });
			if (status.status === 'stopped') {
				if (status.exitstatus !== 'OK') throw new ProviderError(`Proxmox task failed: ${status.exitstatus ?? 'unknown error'}`);
				return;
			}
			await delay(1000, undefined, { signal: this.abort.signal });
		}
		throw new ProviderError('Proxmox task is still running. Check its status in the Proxmox web UI before retrying.', 'timeout');
	}
	async listNodes() {
		const nodes = await this.client.api.nodes.list();
		return nodes.map((n) => ({ id: n.node, name: n.node, status: n.status === 'online' ? 'online' as const : n.status === 'offline' ? 'offline' as const : 'unknown' as const, cpus: n.maxcpu, cpuUsage: n.cpu, memoryMB: n.maxmem === undefined ? undefined : n.maxmem / 1048576, memoryUsedMB: n.mem === undefined ? undefined : n.mem / 1048576 }));
	}
	private readonly addressCache = new Map<string, { at: number; addresses: Map<string, string[]> }>();
	/** What the guest reports about its network, via the QEMU guest agent or the container's interfaces. Empty when unavailable. */
	private async guestAddresses(node: string, id: string, container: boolean, config: object | undefined, maxAgeMs = 60_000): Promise<Map<string, string[]>> {
		const key = `${node}/${id}`;
		const cached = this.addressCache.get(key);
		if (cached && Date.now() - cached.at < maxAgeMs) return cached.addresses;
		const agent = String((config as Record<string, unknown> | undefined)?.agent ?? '');
		// A VM without the agent enabled would only answer with an error.
		if (!container && !/^(1|enabled=1)/.test(agent)) return new Map();
		const init = { signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(4000)]) };
		let addresses = new Map<string, string[]>();
		try {
			addresses = container
				? containerAddresses(await this.client.request('/nodes/{node}/lxc/{vmid}/interfaces', 'GET', { $path: { node, vmid: Number(id) } }, init))
				: agentAddresses(await this.client.request('/nodes/{node}/qemu/{vmid}/agent/network-get-interfaces', 'GET', { $path: { node, vmid: Number(id) } }, init));
		} catch { /* agent not running yet, or no permission: no addresses */ }
		this.addressCache.set(key, { at: Date.now(), addresses });
		return addresses;
	}
	async listVms(node: string): Promise<VmInfo[]> {
		const api = this.client.api.nodes.get(node);
		const [vms, containers] = await Promise.all([api.qemu.list(), api.lxc.list()]);
		for (const key of this.containers) if (key.startsWith(`${node}/`)) this.containers.delete(key);
		for (const guest of containers) this.containers.add(`${node}/${guest.vmid}`);
		return Promise.all([...vms.map((v) => ({ ...v, container: false })), ...containers.map((v) => ({ ...v, container: true }))]
			.map(async (v): Promise<VmInfo> => {
				// A running VM's consoles are those it runs with, not pending changes that apply at its next start.
				const config = v.container ? undefined : await api.qemu.vmid(v.vmid).config.get(v.status === 'running' ? { $query: { current: 1 } } : undefined).then((c) => c as object, () => undefined);
				const note = v.container ? undefined : noConsoleNote(false, config);
				const guestConfig = v.container ? await api.lxc.id(v.vmid).config.get().then((c) => c as object, () => undefined) : config;
				const macs = macAddresses(guestConfig);
				const addresses = v.status === 'running' ? allAddresses(await this.guestAddresses(node, String(v.vmid), v.container, guestConfig)) : [];
				return ({ id: String(v.vmid), displayId: String(v.vmid), ...(macs.length ? { macAddresses: macs } : {}), ...(addresses.length ? { ipAddresses: addresses } : {}), name: v.name || `Guest ${v.vmid}`, state: v.status === 'running' ? 'running' : v.status === 'stopped' ? 'stopped' : 'unknown', guestKind: v.container ? 'container' : 'vm', ...(v.template ? { template: true } : {}), cpus: v.cpus, memoryMB: v.maxmem === undefined ? undefined : v.maxmem / 1048576, uptimeSeconds: v.uptime, consoles: proxmoxConsoles(v.container, config), ...(note ? { displayNote: note } : {}), ...(v.container ? { description: 'LXC container' } : {}) });
			}));
	}
	async getVmDetails(node: string, id: string): Promise<VmDetails> {
		const container = this.isContainer(node, id);
		const config = (container ? await this.container(node, id).config.get() : await this.vm(node, id).config.get()) as Record<string, unknown>;
		const running = await (container ? this.container(node, id).status.current() : this.vm(node, id).status.current()).then((s) => s.status === 'running', () => false);
		const reported = running ? await this.guestAddresses(node, id, container, config, 0) : new Map<string, string[]>();
		return { disks: diskDevices(config, container), nics: mergeAddresses(nicDevices(config, container), reported), devices: hostDevices(config), forwards: [] };
	}
	async getCreateSchema(node: string): Promise<FieldSchema[]> {
		const stores = await this.client.api.nodes.get(node).storage.list();
		const options = stores.filter((s) => s.active && s.enabled && s.content?.split(',').includes('images')).map((s) => ({ value: s.storage, label: s.storage }));
		return [...schema, { key: 'storage', label: 'Disk storage', type: 'select', required: true, options }, { key: 'diskGB', label: 'Disk size', type: 'number', default: 32, min: 1, unit: 'GB', required: true }, { key: 'bridge', label: 'Network bridge', type: 'text', default: 'vmbr0', required: true }, { key: 'iso', label: 'ISO volume (optional)', type: 'text', placeholder: 'local:iso/installer.iso' }];
	}
	private settings(values: FieldValues) {
		const invalid = validateValues(schema, values);
		if (invalid) throw new ProviderError(invalid.message, 'invalid');
		if (!Number.isInteger(Number(values.cores)) || !Number.isInteger(Number(values.memory))) throw new ProviderError('CPU cores and memory must be integers.', 'invalid');
		return { name: String(values.name), cores: Number(values.cores), memory: Number(values.memory), description: String(values.description ?? ''), onboot: values.onboot === true ? 1 as const : 0 as const };
	}
	async createVm(node: string, values: FieldValues): Promise<VmInfo> {
		const fields = await this.getCreateSchema(node);
		const invalid = validateValues(fields, values);
		if (invalid) throw new ProviderError(invalid.message, 'invalid');
		if (!/^[\w.-]+$/.test(String(values.bridge))) throw new ProviderError('Invalid network bridge.', 'invalid');
		const vmid = Number(await this.client.api.cluster.nextid());
		const body = { ...this.settings(values), memory: String(values.memory), vmid, scsihw: 'virtio-scsi-single' as const, scsi0: `${values.storage}:${Number(values.diskGB)}`, net0: `virtio,bridge=${values.bridge}`, ...(values.iso ? { ide2: `${values.iso},media=cdrom`, boot: 'order=ide2;scsi0;net0' } : { boot: 'order=scsi0;net0' }) };
		const upid = await this.client.request('/nodes/{node}/qemu', 'POST', { $path: { node }, $body: body });
		await this.task(node, upid);
		const vm = (await this.listVms(node)).find((v) => v.id === String(vmid));
		if (!vm) throw new ProviderError(`VM ${vmid} was created but could not be read. Refresh the cluster.`);
		return vm;
	}
	async getVmConfig(node: string, id: string) {
		const container = this.isContainer(node, id);
		const config = container ? await this.container(node, id).config.get() : await this.vm(node, id).config.get();
		return { schema, values: { name: ('hostname' in config ? config.hostname : 'name' in config ? config.name : '') ?? '', cores: config.cores ?? 1, memory: memoryMiB(config.memory) ?? 512, description: config.description ?? '', onboot: Boolean(config.onboot) } };
	}
	async updateVm(node: string, id: string, values: FieldValues): Promise<void> {
		const settings = this.settings(values);
		if (this.isContainer(node, id)) {
			const { name, ...rest } = settings;
			await this.container(node, id).config.update({ $body: { ...rest, hostname: name } });
		} else await this.vm(node, id).config.update({ $body: { ...settings, memory: String(settings.memory) } });
	}
	async deleteVm(node: string, id: string, options: DeleteOptions): Promise<void> {
		if (!options.deleteDisks) throw new ProviderError('Proxmox VM deletion also removes its owned disks. Select delete disks to continue.', 'unsupported');
		this.vm(node, id);
		const upid = this.isContainer(node, id) ? await this.container(node, id).destroy() : await this.client.request('/nodes/{node}/qemu/{vmid}', 'DELETE', { $path: { node, vmid: Number(id) } });
		await this.task(node, upid);
	}
	/** `/nodes/{node}/qemu/{vmid}` or `/lxc/{vmid}`: snapshots, clone and template work the same way on both. */
	private guestPath(node: string, id: string): { kind: 'qemu' | 'lxc'; node: string; vmid: number } {
		this.vm(node, id);
		return { kind: this.isContainer(node, id) ? 'lxc' : 'qemu', node, vmid: Number(id) };
	}
	private call<T>(path: string, method: 'GET' | 'POST' | 'DELETE', guest: { kind: string; node: string; vmid: number }, body?: object, extra: Record<string, string> = {}): Promise<T> {
		const request = this.client.request as unknown as (path: string, method: string, args: object, options?: object) => Promise<T>;
		return request.call(this.client, `/nodes/{node}/${guest.kind}/{vmid}${path}`, method, { $path: { node: guest.node, vmid: guest.vmid, ...extra }, ...(body ? { $body: body } : {}) });
	}
	async listSnapshots(node: string, id: string): Promise<Snapshot[]> {
		const guest = this.guestPath(node, id);
		const list = await this.call<{ name: string; description?: string; snaptime?: number; vmstate?: boolean | number }[]>('/snapshot', 'GET', guest);
		// Proxmox lists the running state as a pseudo snapshot called `current`.
		return list.filter((s) => s.name !== 'current').sort((a, b) => (a.snaptime ?? 0) - (b.snaptime ?? 0))
			.map((s) => ({ id: s.name, name: s.name, ...(s.snaptime ? { createdAt: s.snaptime * 1000 } : {}), includesMemory: !!s.vmstate }));
	}
	async createSnapshot(node: string, id: string, name: string): Promise<Snapshot> {
		if (!/^[A-Za-z][\w-]{1,39}$/.test(name)) throw new ProviderError('A snapshot name starts with a letter, has 2 to 40 letters, digits, "-" or "_" and no spaces.', 'invalid');
		const guest = this.guestPath(node, id);
		await this.task(node, await this.call<string>('/snapshot', 'POST', guest, { snapname: name }), 600_000);
		return (await this.listSnapshots(node, id)).find((s) => s.id === name) ?? { id: name, name, includesMemory: false };
	}
	async revertSnapshot(node: string, id: string, snapshotId: string): Promise<void> {
		const guest = this.guestPath(node, id);
		await this.task(node, await this.call<string>('/snapshot/{snapname}/rollback', 'POST', guest, undefined, { snapname: snapshotId }), 600_000);
	}
	async deleteSnapshot(node: string, id: string, snapshotId: string): Promise<void> {
		const guest = this.guestPath(node, id);
		await this.task(node, await this.call<string>('/snapshot/{snapname}', 'DELETE', guest, undefined, { snapname: snapshotId }), 600_000);
	}
	async cloneVm(node: string, id: string, name: string): Promise<VmInfo> {
		if (!/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(name)) throw new ProviderError('A machine name uses letters, digits, "-" and "." only (a DNS name).', 'invalid');
		const guest = this.guestPath(node, id);
		const newid = Number(await this.client.api.cluster.nextid());
		// A full clone has its own disks, as `cloneVm` promises; Proxmox would otherwise link to the template.
		await this.task(node, await this.call<string>('/clone', 'POST', guest, { newid, full: 1, ...(guest.kind === 'lxc' ? { hostname: name } : { name }) }), 3_600_000);
		const vm = (await this.listVms(node)).find((v) => v.id === String(newid));
		if (!vm) throw new ProviderError(`VM ${newid} was cloned but could not be read. Refresh the cluster.`);
		return vm;
	}
	async setTemplate(node: string, id: string, template: boolean): Promise<void> {
		if (!template) throw new ProviderError('Proxmox cannot turn a template back into a VM. Clone it into a new machine instead.', 'unsupported');
		const guest = this.guestPath(node, id);
		await this.task(node, await this.call<string>('/template', 'POST', guest, {}), 600_000);
	}
	async power(node: string, id: string, action: PowerAction): Promise<void> {
		if (this.isContainer(node, id)) {
			if (action === 'reset') throw new ProviderError('LXC containers support reboot rather than hardware reset.', 'unsupported');
			const status = this.container(node, id).status;
			await this.task(node, await status[action]());
			return;
		}
		const status = this.vm(node, id).status;
		const upid = await ({ start: () => status.start(), shutdown: () => status.shutdown(), reboot: () => status.reboot(), stop: () => status.stop(), reset: () => status.reset() })[action]();
		await this.task(node, upid);
	}
	private resourceSample?: { expires: number; promise: ReturnType<Client['api']['cluster']['resources']['index']> };
	private resources() {
		if (!this.resourceSample || this.resourceSample.expires <= Date.now()) {
			const promise = this.client.api.cluster.resources.index({ $query: { type: 'vm' } });
			this.resourceSample = { expires: Date.now() + 2000, promise };
			void promise.catch(() => { if (this.resourceSample?.promise === promise) this.resourceSample = undefined; });
		}
		return this.resourceSample.promise;
	}
	async getVmStats(node: string, id: string) {
		const [current, resources] = await Promise.allSettled([
			this.isContainer(node, id) ? this.container(node, id).status.current() : this.vm(node, id).status.current(),
			this.resources()
		]);
		const resource = resources.status === 'fulfilled' ? resources.value.find((r) => r.node === node && String(r.vmid) === id) : undefined;
		if (current.status === 'rejected' && !resource) throw current.reason;
		const s = { ...resource, ...(current.status === 'fulfilled' ? current.value : {}) };
		return {
			timestamp: Date.now(), uptimeSeconds: s.uptime, cpuUsage: s.cpu,
			memoryUsedMB: s.mem === undefined ? undefined : s.mem / 1048576,
			memoryMB: s.maxmem === undefined ? undefined : s.maxmem / 1048576,
			diskIo: s.diskread !== undefined && s.diskwrite !== undefined ? { readBytes: s.diskread, writeBytes: s.diskwrite } : undefined,
			diskUsage: s.disk !== undefined || s.maxdisk !== undefined ? { usedBytes: s.disk, capacityBytes: s.maxdisk } : undefined,
			network: s.netin !== undefined && s.netout !== undefined ? { rxBytes: s.netin, txBytes: s.netout } : undefined
		};
	}
	async openConsole(node: string, id: string, kind: ConsoleKind): Promise<ConsoleStream> {
		this.vm(node, id);
		if (kind !== 'vnc' && kind !== 'serial') throw new ProviderError('Unsupported Proxmox console type.', 'unsupported');
		const container = this.isContainer(node, id);
		if (container && kind === 'vnc') throw new ProviderError('Use Terminal for LXC containers.', 'unsupported');
		let serial: ReturnType<typeof serialDevice>;
		if (kind === 'serial' && !container) {
			const config = await this.vm(node, id).config.get({ $query: { current: 1 } });
			serial = serialDevice(config);
			if (!serial) throw new ProviderError('This VM needs a serial socket device. Add a serial port in Proxmox Hardware and configure the guest OS to use its serial console.', 'unsupported');
		}
		try {
			const client = this.client;
			this.abort.signal.throwIfAborted();
			// The node and type are known here: the helpers then skip their /cluster/resources lookup.
			const location = { node, type: container ? 'lxc' as const : 'qemu' as const };
			const display = kind === 'vnc' ? client.helpers.display(Number(id), { location }) : undefined;
			const session = kind === 'serial'
				? await client.helpers.terminal(Number(id), { location, ...(serial ? { serial } : {}) }).open({ rejectUnauthorized: this.verifyTls, reconnect: false })
				: await display!.open({ rejectUnauthorized: this.verifyTls });
			const console = consoleStream(session, kind === 'serial');
			this.consoles.add(console);
			console.stream.once('close', () => this.consoles.delete(console));
			if (display?.ticket) console.credentials = { password: display.ticket.ticket };
			await new Promise<void>((resolve, reject) => {
				const timer = setTimeout(() => { console.dispose(); reject(new ProviderError('Proxmox console connection timed out.', 'timeout')); }, 30_000);
				const finish = (error?: Error) => { clearTimeout(timer); session.removeListener('ready', ready); session.removeListener('error', failed); session.removeListener('close', closed); error ? reject(error) : resolve(); };
				const ready = () => finish();
				const closedMessage = kind === 'serial' && client.tokenAuthorizationHeader() ? TOKEN_TERMINAL_REFUSED : 'Proxmox closed the console connection. Check VM.Console permission and guest console configuration.';
				// termproxy refusing the sign-in arrives as this error, just before the close.
				const failed = (error: Error) => { finish(error.message === TERMINAL_SIGN_IN_REFUSED ? new ProviderError(closedMessage, 'permission') : error); console.dispose(); };
				const closed = () => finish(new ProviderError(closedMessage, 'permission'));
				session.once('ready', ready); session.once('error', failed); session.once('close', closed);
			});
			return console;
		} catch (error) {
			if (/HTTP (401|403)|Unexpected server response: (401|403)/.test(String(error))) throw new ProviderError('Proxmox rejected console access for the configured credentials. Check their effective VM.Console permission and whether this Proxmox version supports tokens on this console endpoint.', 'permission');
			throw error;
		}
	}
	/** Opens Proxmox's stand-alone console page (noVNC, or xterm.js without a display) in the browser. */
	/** Forgets the stored ticket. Proxmox has no logout call: the ticket only expires on its own. */
	async signOut(): Promise<void> { await this.endSession?.(); }
	async openExternal(node: string, id: string): Promise<void> {
		this.vm(node, id);
		const container = this.isContainer(node, id);
		const display = container ? false : await this.vm(node, id).config.get({ $query: { current: 1 } }).then((config) => hasDisplay(config as object), () => true);
		await this.openUrl(consoleUrl(this.baseUrl, node, id, container, display));
	}
	dispose(): void { this.abort.abort(); for (const console of this.consoles) console.dispose(); this.consoles.clear(); this.client.events.stopListening(); this.cleanup(); }
}
