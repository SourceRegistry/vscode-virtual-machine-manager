<script lang="ts">
	import { onMount } from 'svelte';
	import RFB from '@novnc/novnc';
	import type { BootData, ConsoleStatus } from '../../../shared/protocol';
	import ConsoleOverlay from '../components/ConsoleOverlay.svelte';
	import { PostMessageChannel } from '../console/PostMessageChannel';
	import { SecuritySniffer, unsupportedSignIn } from '../console/rfbSecurity';
	import { keysym, normalizeNewlines, sleep, TYPING_DELAY_MS, usKey, XK_SHIFT_L } from '../console/typing';
	import { onMessage, post } from '../rpc/bridge';

	let { boot }: { boot: BootData } = $props();

	let screen: HTMLDivElement;
	let status = $state<ConsoleStatus>('connecting');
	let message = $state<string | undefined>();
	// svelte-ignore state_referenced_locally
	let scale = $state(boot.settings?.scaleViewport ?? true);
	let rfb: RFB | undefined;
	let channel: PostMessageChannel | undefined;
	let password: string | undefined;
	let awaitingPassword = false;
	/** What the server offered to sign in with, and whether noVNC got past the sign-in. */
	let sniffer = new SecuritySniffer();
	let connected = false;

	function createSession() {
		password = undefined;
		awaitingPassword = false;
		sniffer = new SecuritySniffer();
		connected = false;
		rfb?.disconnect();
		channel = new PostMessageChannel();
		rfb = new RFB(screen, channel, { shared: true });
		rfb.scaleViewport = scale;
		rfb.resizeSession = false;
		rfb.focusOnClick = true;
		rfb.background = 'var(--vscode-editor-background)';
		const current = rfb;
		rfb.addEventListener('credentialsrequired', () => {
			if (rfb !== current) return;
			if (password !== undefined) current.sendCredentials({ password });
			else {
				// The provider gave none (e.g. QEMU `-vnc …,password=on`): the host asks the user.
				awaitingPassword = true;
				post({ kind: 'console.credentialsRequired' });
			}
		});
		rfb.addEventListener('connect', () => {
			if (rfb !== current) return;
			connected = true;
			current.focus();
		});
		rfb.addEventListener('disconnect', (event) => {
			if (rfb !== current) return;
			const clean = (event as CustomEvent<{ clean: boolean }>).detail?.clean;
			if (status === 'open') {
				status = clean ? 'closed' : 'error';
				// Dropped before signing in: noVNC only logs why. The server's offer says whether it was the sign-in.
				const signIn = !connected && sniffer.types ? unsupportedSignIn(sniffer.types) : undefined;
				message = signIn
					? `The display asks for ${signIn}, which the built-in viewer cannot do. Open it with a native VNC client.`
					: clean
						? 'The VNC session ended.'
						: 'The VNC connection was lost.';
			}
		});
		rfb.addEventListener('securityfailure', (event) => {
			if (rfb !== current) return;
			status = 'error';
			message = `Authentication failed: ${(event as CustomEvent<{ reason?: string }>).detail?.reason ?? 'unknown reason'}`;
		});
	}

	let typing = 0;

	/** Types text as keysyms (the VNC server maps them to keys); shifted characters press Shift. */
	async function typeText(text: string) {
		const run = ++typing;
		const target = rfb;
		for (const char of normalizeNewlines(text)) {
			if (run !== typing || rfb !== target || !target) return;
			const key = usKey(char);
			if (key?.shift) target.sendKey(XK_SHIFT_L, 'ShiftLeft', true);
			target.sendKey(keysym(char), key?.code ?? null);
			if (key?.shift) target.sendKey(XK_SHIFT_L, 'ShiftLeft', false);
			await sleep(TYPING_DELAY_MS);
		}
	}

	onMount(() => {
		const unsubscribe = onMessage((msg) => {
			switch (msg.kind) {
				case 'console.credentials':
					password = msg.password;
					if (awaitingPassword && rfb) {
						awaitingPassword = false;
						rfb.sendCredentials({ password });
					}
					break;
				case 'console.status':
					status = msg.status;
					message = msg.message;
					if (msg.status === 'connecting') createSession();
					else if (msg.status === 'open') channel?.markOpen();
					else channel?.markClosed(msg.message);
					break;
				case 'console.data':
					if (!connected) sniffer.push(msg.data);
					channel?.receive(msg.data);
					break;
				case 'console.type':
					if (status === 'open') void typeText(msg.text);
					break;
				case 'console.command':
					if (msg.command === 'ctrlAltDel') rfb?.sendCtrlAltDel();
					if (msg.command === 'toggleScaling') {
						scale = !scale;
						if (rfb) rfb.scaleViewport = scale;
					}
					break;
			}
		});
		post({ kind: 'ready' });
		return () => {
			unsubscribe();
			rfb?.disconnect();
		};
	});
</script>

<div class="console" class:scrollable={!scale}>
	<div class="screen" bind:this={screen} aria-label="Graphical console of {boot.vmName}"></div>
	<ConsoleOverlay {status} {message} />
</div>

<style>
	.console {
		position: fixed;
		inset: 0;
		background: var(--vscode-editor-background);
		overflow: hidden;
	}

	.console.scrollable {
		overflow: auto;
	}

	.screen {
		width: 100%;
		height: 100%;
	}
</style>
