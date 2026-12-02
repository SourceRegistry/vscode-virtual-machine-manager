import { describe, expect, it } from 'vitest';
import { HyperVConnection, mapState, sessionMode, toVmInfo, type ConsoleMode } from '../src/HyperVProvider';
import * as scripts from '../src/scripts';
import { buildCommand } from '../src/PowerShellSession';

describe('Hyper-V state mapping', () => {
	it('maps Hyper-V states to VM states', () => {
		expect(mapState('Running')).toBe('running');
		expect(mapState('Off')).toBe('stopped');
		expect(mapState('Saved')).toBe('saved');
		expect(mapState('Paused')).toBe('paused');
		expect(mapState('Stopping')).toBe('stopping');
		expect(mapState('Starting')).toBe('starting');
		expect(mapState('Other')).toBe('unknown');
	});

	it('converts raw Get-VM output', () => {
		const vm = toVmInfo({
			Id: '6b1ab849-11fc-48fc-8bcd-179abb91f4ae',
			Name: 'web',
			State: 'Running',
			Cpus: 4,
			MemoryMB: 3000,
			StartupMB: 4096,
			Uptime: 120,
			Generation: 2,
			Notes: '',
			Ips: ['fe80::1', '2001:db8::5', '10.0.0.5'],
			ComPort: '\\\\.\\pipe\\web'
		});
		expect(vm).toMatchObject({ state: 'running', memoryMB: 3000, consoles: ['rdp', 'serial'], uptimeSeconds: 120 });
		expect(vm.ipAddresses).toEqual(['10.0.0.5', '2001:db8::5']);
	});

	it('uses startup memory and no serial console when off without COM port', () => {
		const vm = toVmInfo({
			Id: 'x',
			Name: 'db',
			State: 'Off',
			Cpus: 2,
			MemoryMB: 0,
			StartupMB: 2048,
			Uptime: 0,
			Generation: 1,
			Notes: 'note',
			Ips: null,
			ComPort: ''
		});
		expect(vm).toMatchObject({ state: 'stopped', memoryMB: 2048, consoles: ['rdp'], description: 'note', ipAddresses: [] });
	});
});

describe('PowerShell command framing', () => {
	it('keeps parameters out of the script text', () => {
		const command = buildCommand(7, 'Get-VM -Id $p.id', { id: "'; Remove-Item C:\\ -Recurse; '" });
		expect(command).not.toContain('Remove-Item');
		expect(command.endsWith('\n')).toBe(true);
		expect(command.split('\n')).toHaveLength(2);
		expect(command).toContain("'<<VMM:7:OK:'");
	});
});

describe('VMConnect session mode', () => {
	it('opens enhanced only when the guest is ready for it, unless the setting fixes the mode', () => {
		expect(sessionMode('auto', 2)).toBe('enhanced');
		// 3: the host or machine does not allow it; 6: allowed, guest not ready (firmware, boot, no xrdp)
		expect(sessionMode('auto', 3)).toBe('basic');
		expect(sessionMode('auto', 6)).toBe('basic');
		expect(sessionMode('auto', undefined)).toBe('basic');
		expect(sessionMode('basic', 2)).toBe('basic');
		expect(sessionMode('enhanced', 6)).toBe('enhanced');
	});

	/** A connection whose PowerShell answers from a table by script; no powershell.exe is started. */
	const connection = (mode: ConsoleMode, enhanced: number | Error) => {
		const log = { info() {}, warn() {}, error() {}, debug() {} };
		const c = new HyperVConnection(log, mode);
		const asked: string[] = [];
		(c as unknown as { run: (session: unknown, script: string) => Promise<unknown[]> }).run = async (_session, script) => {
			if (script === scripts.VM_CONSOLE_CIM) {
				asked.push('console');
				if (enhanced instanceof Error) throw enhanced;
				return [{ Name: 'win11', State: 'Running', ComPort: '', Enhanced: enhanced }];
			}
			return [{ User: 'alex', Domain: 'PC', MicrosoftAccount: '', Passwordless: false }];
		};
		return { c, asked };
	};
	const VM = '6b1ab849-11fc-48fc-8bcd-179abb91f4ae';

	it('asks Hyper-V per machine in automatic mode, and falls back to basic when it cannot tell', async () => {
		const ready = connection('auto', 2);
		expect((await ready.c.getRdpTarget('host', VM)).vmConnect).toEqual({ vmId: VM, mode: 'enhanced' });
		const booting = connection('auto', 6);
		expect((await booting.c.getRdpTarget('host', VM)).vmConnect).toEqual({ vmId: VM, mode: 'basic' });
		const failing = connection('auto', new Error('Access denied'));
		expect((await failing.c.getRdpTarget('host', VM)).vmConnect).toEqual({ vmId: VM, mode: 'basic' });
		// A fixed mode needs no question.
		const fixed = connection('enhanced', 6);
		expect((await fixed.c.getRdpTarget('host', VM)).vmConnect).toEqual({ vmId: VM, mode: 'enhanced' });
		expect(fixed.asked).toEqual([]);
	});
});
