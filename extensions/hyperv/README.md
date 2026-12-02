# VM Manager – Hyper-V

Hyper-V provider for [VM Manager](https://marketplace.visualstudio.com/items?itemName=sourceregistry.vm-manager).
Manage the Hyper-V virtual machines on your Windows machine from VS Code.

* List, create, edit and delete virtual machines (generation 1 and 2, Secure Boot templates,
  switches, ISO, dynamic memory, automatic start/stop, checkpoints).
* Start, shut down (integration services), reboot and power off.
* Interactive graphical console in an editor tab: the same RDP connection *Virtual Machine
  Connection* (vmconnect) uses, rendered by an in-editor RDP client. Keyboard, mouse,
  Ctrl+Alt+Del, scaling and *Open in New Window* work as in other consoles.
  * Signs in with the Windows account VS Code runs as, like vmconnect: no password and no
    elevation (the account must be allowed to manage Hyper-V, e.g. member of "Hyper-V
    Administrators"). This uses Windows' SSPI (Negotiate) through PowerShell.
  * If that fails, or with the cluster setting *Console sign-in: Ask for a user name and password*,
    it asks for an account instead (for a Microsoft account: `MicrosoftAccount\you@example.com` and
    the account password, not the PIN). That sign-in is stored in your OS keychain; **VM: Forget
    Console Sign-in** removes it.
  * *Automatic* (default, cluster setting *Graphical console*) opens an enhanced session when Hyper-V
    reports the guest ready for one, and a basic session otherwise, like vmconnect. It decides when
    the console opens: reconnect once the guest has started to switch to enhanced.
  * *Basic session* always shows the VM's own screen, including firmware and boot. *Enhanced
    session* always asks for one; it needs guest support (Windows, or Linux with xrdp).
  * Hyper-V allows one basic console connection per VM; connecting takes over an open vmconnect
    window.
* Details page with disks, DVD drives, network adapters and live CPU and memory; change or eject the ISO.
* **PCI passthrough (Discrete Device Assignment)**, experimental: dismount a host device and assign it to a VM
  on Windows Server. The commands are shown and confirmed first. Not verified on real hardware yet.
* One click to the native *Virtual Machine Connection*.
* Serial console on the COM1 named pipe (requires VS Code to run as administrator).

## Requirements

* Windows 10/11 Pro, Enterprise or Education, or Windows Server, with Hyper-V enabled.
* Your account in the **Hyper-V Administrators** group (or VS Code running elevated).
* PowerShell in full language mode. Machines locked down with AppLocker or Windows Defender Application Control run it
  in ConstrainedLanguage mode, which the provider cannot work in; it tells you so.

Run **VM: Check Hyper-V Prerequisites** to verify the setup.

## Tested

An end-to-end test runs the provider against a real Hyper-V (Windows 11 Pro, 2026-11-13): host facts, create,
settings and rename, details, CPU and memory, screen preview, eject and insert, the VMConnect port, checkpoints,
templates, clone and delete with disks. Run it with
`VMM_E2E_HYPERV=1 npx vitest run extensions/hyperv/test/hyperv.e2e.test.ts`; it only touches the `vmm-e2e-*`
machine it creates. Not verified: device assignment (needs Windows Server), the serial console as a non-administrator.

The list, settings, details, checkpoints and DVD media go through WMI (CIM) directly rather than the Hyper-V cmdlets:
the cmdlets answer from a cache that is about 5 seconds behind after a change. `cim.e2e.test.ts` checks that the CIM
reads give the same result as the cmdlets for every VM on the host (read-only).
