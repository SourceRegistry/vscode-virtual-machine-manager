# Changelog

# [1.6.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.5.1...vm-manager-libvirt-v1.6.0) (2026-12-02)


### Features

* libvirt displays on unix sockets over SSH, and clear reasons when there is none ([72fb497](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/72fb4977c5c78d0d8e2c920ac29deb71fd13faa6))
* say why a display cannot be opened (SPICE, SASL, TLS) ([da1c095](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/da1c095fd0f08adcfa18cefb977c23214b9b4b60))

## [1.5.1](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.5.0...vm-manager-libvirt-v1.5.1) (2026-11-13)


### Bug Fixes

* attach the cloud-init seed on virtio-scsi so Debian cloud images see it ([56ba682](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/56ba682d936f6d1102fcc85d7765ff538fe7e873))

# [1.5.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.4.0...vm-manager-libvirt-v1.5.0) (2026-11-13)


### Features

* attach an existing disk image ([59558a6](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/59558a61f472ca0c2a57cd60f2a5ad4cc3fe28f2))
* disk management for QEMU and libvirt ([994ff94](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/994ff94537a68e129b770f777562c8ac1568f89d))
* disk sizes in a form with a number field and MB/GB ([926899d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/926899d02f7b72fe1f6bbf669b4da4eefe16f352))

# [1.4.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.3.1...vm-manager-libvirt-v1.4.0) (2026-11-12)


### Features

* Groups view with Favorites and user-defined groups ([fd3920b](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/fd3920b69110d753d7337fb48363598f497de7ae))
* **libvirt:** shutdown countdown, emulated domains and libvirt's domain log ([4898da7](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/4898da7a298954590fa7b6f245b85874043d352b))
* **sdk:** shutdown timeout, emulated guests, hypervisor logs, and an API for other extensions ([8a78690](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/8a78690cf601899ee5ad925714920f05f86a1df9))

## [1.3.1](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.3.0...vm-manager-libvirt-v1.3.1) (2026-11-12)


### Bug Fixes

* **libvirt:** serial console echoed guest output back and leaked threads ([195d9bb](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/195d9bb0a246f99f725f98811588722b2ab7b6a0))

# [1.3.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.2.0...vm-manager-libvirt-v1.3.0) (2026-11-12)


### Bug Fixes

* **sdk:** a missing file in the guest is not a missing guest agent ([2bbd5a7](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/2bbd5a7315a22bf89a0917eda4adf1bfc664f737))


### Features

* **libvirt:** commands and files in the guest; guest memory from the balloon ([503654a](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/503654a71732617a5209d9a5d24ebbe0c99bf550))
* **sdk:** run commands and copy files in a guest through its agent ([02ccf2d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/02ccf2d61dad310cff89b8312ba6db192b8791b6))

# [1.2.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.1.0...vm-manager-libvirt-v1.2.0) (2026-11-12)


### Bug Fixes

* **libvirt:** ARM guests on Linux hosts, a first pool for qemu:///system; SSH end-to-end test ([c3ecc2d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/c3ecc2d600881b85c0fb2e6b97eff4d3fcfe4fca))
* **sdk:** fall back to Debian's generic image when latest has no genericcloud ([4b9c217](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/4b9c217ea3dc60c2ccc0a3dfd702d1595b03721e))


### Features

* **libvirt:** create domains from a cloud image with cloud-init ([a461889](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/a4618894a5bf2d22db0f3ffbcf6dd6f19ab0be79))
* **libvirt:** create domains from an installer ISO ([864f610](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/864f610021dcc57a0f2349fd185205004707d8da))
* **libvirt:** port forwards for domains on user-mode networking ([7be9a1d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/7be9a1d4eaa833a1e9a75f010932fe846a3d3e23))

# [1.1.0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/compare/vm-manager-libvirt-v1.0.0...vm-manager-libvirt-v1.1.0) (2026-11-10)


### Features

* **libvirt:** official libvirt logo as the extension badge; per-provider feature table ([fb64f90](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/fb64f909c446df16913e2fcf4386e39ecad4b8a2))

# 1.0.0 (2026-11-10)


### Bug Fixes

* **libvirt:** find virsh.exe with Windows paths; leave PATH alone on Windows ([24918cf](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/24918cf4c1dd9e4ce462a10ddcb0fab7a401df43))
* **proxmox:** ask for the password unless the cluster remembers it ([e2f6e58](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/e2f6e583d20bd7dda158a9ffd8fdceb884cd5802))
* **qemu:** shutdown no longer hangs when the guest ignores ACPI ([674d3d4](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/674d3d4b27efc31cd2c72d4bb5f1bb93a3baa5cd))


### Features

* cancel a connection attempt that is waiting on a sign-in ([addddb5](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/addddb52f46822bf52905f4045eab0a05a42cfeb))
* connect to a running VM with Remote-SSH ([d30071e](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/d30071eb2072dce8918045bfb941240127ec07f4))
* Detach for attached VMs, progress while attaching, remote marker in the tree ([40cb3fc](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/40cb3fc23d0ad20f43fdc1b069c9695a5dfb8cb6))
* device passthrough (USB hot-plug, Linux VFIO, Hyper-V DDA) ([8b766ae](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/8b766aefbb307ef248b14ca153c1271c4d2cd4bc))
* distinct tree icon for templates, container badge and icon for Proxmox LXC ([00346a3](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/00346a3f5f9d842e122e1f3f44697badc9fb5386))
* eject-fill icon and an eject button in the VM settings ([f0a204b](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/f0a204bb092fa386f023106ce364c2603016e6a3))
* hardware inventory, live stats and quick media eject ([c83ae62](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/c83ae62a867efd2550c089164462459c87ee5487))
* in-editor RDP console for Hyper-V VMs ([28c360d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/28c360d668ed24d2c5042bf12099b067f8bf1866))
* **libvirt:** libvirt provider through virsh (domains, power, details, consoles, media, snapshots) ([17994ca](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/17994ca8713641a60fc59742fd60a5cb7623696e))
* never prompt for sign-in when the extension connects by itself ([fe06316](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/fe0631657f740a37171baddd4d5aaedc7e25cc96))
* overview dashboard with node gauges, all-VMs table and bulk actions ([1ac4389](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/1ac4389a57b1ef8144a7f2474e939976205e4b18))
* pick the SSH host of a QEMU cluster from the ssh config ([c24664d](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/c24664d01e2e5d73d42e5277e654bdffc6bc7d78))
* **proxmox:** wait 15 minutes for the OpenID sign-in ([e3910b6](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/e3910b6fa095e7e63c735661489e7c29aee4eff2))
* **qemu:** attach to running VMs and import from folders ([9eab4e9](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/9eab4e963bdc5c224de47ad820543d54d70439fd))
* **qemu:** choose Local or Remote (SSH) for a cluster ([9d32f9c](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/9d32f9ceb6b776afb1ba88815ce6c818253f681b))
* **qemu:** clone a stopped VM into an independent copy ([e5b70ce](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/e5b70ced090620106a1c28f7db67e7985b7b6247))
* **qemu:** create a VM from a cloud image with cloud-init ([30426b0](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/30426b0e29dd091dfc880ce810bfacd3ba5dac9c))
* **qemu:** live port forwards with ssh/browser actions ([bb89ff7](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/bb89ff78f9b35e457d84d1a529dfba76b53fffa8))
* **qemu:** run QEMU on another Linux computer over SSH ([fcb19a9](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/fcb19a92962afbee7e877150a1fc4c5813ab0307))
* **qemu:** snapshots of a VM's disks ([bf52865](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/bf52865cec9bcde6a399639c950e39f5e819ae82))
* **sdk:** conditional connection fields; sign-in method shows its own fields ([c85ca61](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/c85ca611c62389f00db9c62b19f886f6f490a21f))
* **sdk:** negotiate a provider API version range with the core ([6182c8c](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/6182c8cb902aa1fd3576c1ab9aa37d8513369616))
* search virtual machines by name, id, IP or MAC ([19e487c](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/19e487c7c419f806b0533c8c791d7d8370692358))
* share browser sign-in UI and cleanup across providers ([76e7327](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/76e73270fce15fde8459c65d58ea10dc3c2c6840))
* sign out of a cluster that uses a session ([385fbe9](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/385fbe96075d9b10e187e0e6c4d74e49081439a9))
* templates — convert a stopped VM, create machines from it ([1fa1191](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/1fa11916546a677ef9f852199e1e2f273815b42b))
* **tree:** open the terminal of terminal-only resources, hide serial next to a display ([c35d78f](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/c35d78fecb89998d368aeed8d0f36790eec04b6a))
* **tree:** show the Proxmox VMID beside the guest name ([21c820b](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/21c820b2a0e9a1ff03887b77a5a9bd1184370bae))
* VM Manager extension with Hyper-V and QEMU providers ([2be84db](https://github.com/SourceRegistry/vscode-virtual-machine-manager/commit/2be84dbda1de814a2b7dfc29cc7f4faf0bc675f7))
