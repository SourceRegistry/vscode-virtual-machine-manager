import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '@vmm/sdk';
import { openVncConsole } from '../src/console';
import { vmConsoleNote, vmInfo } from '../src/inventory';
import { NutanixConnection } from '../src/NutanixProvider';
import { clusters, list, PE, prism, vm, VM1 } from './fake';

vi.mock('../src/console', async (actual) => ({ ...(await actual<typeof import('../src/console')>()), openVncConsole: vi.fn() }));
const opened = vi.mocked(openVncConsole);
const stream = () => ({ stream: { once: vi.fn() }, dispose: vi.fn() }) as never;

function connection(routes: Record<string, unknown>) {
	const fake = prism(routes);
	return { ...fake, connection: new NutanixConnection(fake.client, true, async () => undefined) };
}

describe('Nutanix console choice', () => {
	it('says why a VM has no console, and mentions serial ports Prism cannot reach', () => {
		expect(vmConsoleNote({ vga_console_enabled: true })).toBeUndefined();
		expect(vmConsoleNote({})).toBeUndefined();
		expect(vmConsoleNote({ vga_console_enabled: false })).toMatch(/VGA console is turned off/);
		expect(vmConsoleNote({ vga_console_enabled: false })).not.toMatch(/serial/);
		expect(vmConsoleNote({ vga_console_enabled: false, serial_port_list: [{ index: 0 }] })).toMatch(/serial ports are only reachable from the AHV host/);
		expect(vmInfo(vm(VM1, { resources: { vga_console_enabled: false } }))).toMatchObject({ consoles: [], displayNote: expect.stringContaining('VGA console') });
		expect(vmInfo(vm(VM1)).displayNote).toBeUndefined();
	});

	it('reads the console setting as the list does: the spec while Prism has not reported the VM yet', async () => {
		const pending = vm(VM1, { resources: { vga_console_enabled: false } });
		delete pending.status!.resources;
		const { connection: c } = connection({ [`GET /vms/${VM1}`]: pending });
		expect(vmInfo(pending).consoles).toEqual([]);
		await expect(c.openConsole(PE, VM1, 'vnc')).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('VGA console is turned off') });
		expect(opened).not.toHaveBeenCalled();
	});

	it('names the VM\'s cluster to Prism Central, not to Prism Element', async () => {
		opened.mockResolvedValue(stream());
		const central = connection({ [`GET /vms/${VM1}`]: vm(VM1), 'POST /clusters/list': list(clusters) });
		await central.connection.openConsole(PE, VM1, 'vnc');
		expect(opened.mock.lastCall![0]).toBe(`wss://pc.test:9440/vnc/vm/${VM1}/proxy?proxyClusterUuid=${PE}`);

		const element = connection({ [`GET /vms/${VM1}`]: vm(VM1), 'POST /clusters/list': list([clusters[1]]) });
		await element.connection.openConsole(PE, VM1, 'vnc');
		await element.connection.openConsole(PE, VM1, 'vnc');
		expect(opened.mock.lastCall![0]).toBe(`wss://pc.test:9440/vnc/vm/${VM1}/proxy`);
		// Asked once per connection.
		expect(element.calls.filter((c) => c.path === '/clusters/list')).toHaveLength(1);

		// The cluster list failed: name the cluster, as before.
		const unknown = connection({ [`GET /vms/${VM1}`]: vm(VM1) });
		await unknown.connection.openConsole(PE, VM1, 'vnc');
		expect(opened.mock.lastCall![0]).toContain(`proxyClusterUuid=${PE}`);
	});

	it('names a hypervisor other than AHV when the proxy refuses its VM', async () => {
		opened.mockRejectedValue(new ProviderError('Prism refused the console connection (HTTP 404).', 'unsupported'));
		const esx = connection({ [`GET /vms/${VM1}`]: vm(VM1, { resources: { hypervisor_type: 'ESX' } }), 'POST /clusters/list': list(clusters) });
		await expect(esx.connection.openConsole(PE, VM1, 'vnc')).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('runs on ESX') });
		const ahv = connection({ [`GET /vms/${VM1}`]: vm(VM1, { resources: { hypervisor_type: 'AHV' } }), 'POST /clusters/list': list(clusters) });
		await expect(ahv.connection.openConsole(PE, VM1, 'vnc')).rejects.toThrow(/^Prism refused the console connection \(HTTP 404\)\.$/);
	});
});
