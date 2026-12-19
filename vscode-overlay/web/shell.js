/*---------------------------------------------------------------------------------------------
 *  Copyright (c) vsdroid contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, create, URI } from './out/vs/workbench/workbench.web.main.internal.js';

const androidBridge = window.AndroidBridge;
if (!androidBridge) {
	throw new Error('AndroidBridge no está disponible');
}

const pending = new Map();

// Native side resolves requests by id through this global.
window.__vsdroidResolve = (id, payload) => {
	const numericId = Number(id);
	const entry = pending.get(numericId);
	if (!entry) {
		return;
	}
	pending.delete(numericId);
	entry.resolve(payload);
};

// Bridge consumed by VsdroidFileSystemProvider (and any future native-backed service).
window.vsdroidNative = {
	call(op, args) {
		return new Promise(resolve => {
			const id = Number(androidBridge.invoke(op, JSON.stringify(args ?? {})));
			pending.set(id, { resolve });
		});
	}
};

const workspacePath = androidBridge.defaultWorkspace();

const workspaceProvider = {
	workspace: { folderUri: URI.file(workspacePath) },
	payload: Object.create(null),
	trusted: true,
	async open() {
		// Single-folder port: opening other folders is not supported in this phase.
		return false;
	}
};

performance.mark('code/willLoadWorkbenchMain');

// Layout móvil: la barra superior propia vive en index.html y el workbench se
// monta en #vsdroid-workbench; getClientArea() usa clientWidth/Height del div,
// así que el grid queda exactamente bajo la barra. El titlebar, la activity
// bar y el command center del workbench se apagan por settings, no por CSS.
const workbenchHost = document.getElementById('vsdroid-workbench');

const MOBILE_DEFAULTS = {
	// IA integrada (Copilot/Chat) retirada en la Fase 1: ver archive/ai-agent/.
	'chat.disableAIFeatures': true,
	// El workbench no pinta su propia barra superior: la de vsdroid la sustituye.
	'window.menuBarVisibility': 'hidden',
	'window.commandCenter': false,
	'workbench.activityBar.location': 'hidden',
	'workbench.layoutControl.enabled': false,
	'workbench.startupEditor': 'none',
	'telemetry.telemetryLevel': 'off',
	'extensions.autoCheckUpdates': false,
	'extensions.autoUpdate': false
};

const monacoWorkbench = () => document.querySelector('.monaco-workbench');

const sidebarVisible = () => {
	const wb = monacoWorkbench();
	return Boolean(wb && !wb.classList.contains('nosidebar'));
};

const runCommand = (id, ...args) => {
	try {
		commands.executeCommand(id, ...args);
	} catch (error) {
		console.error(`[vsdroid] comando ${id}:`, error);
	}
};

// --- Barra superior ---------------------------------------------------------

const toggleExplorer = () => {
	if (sidebarVisible()) {
		runCommand('workbench.action.closeSidebar');
	} else {
		runCommand('workbench.view.explorer');
	}
};

const wireTopbar = () => {
	const actions = [
		['vsdroid-tb-back', () => window.vsdroidBack()],
		['vsdroid-tb-explorer', toggleExplorer],
		['vsdroid-tb-search', () => runCommand('search.action.openEditor')],
		['vsdroid-tb-quickopen', () => runCommand('workbench.action.quickOpen')],
		['vsdroid-tb-commands', () => runCommand('workbench.action.showCommands')],
		['vsdroid-tb-save', () => runCommand('workbench.action.files.save')]
	];
	for (const [id, handler] of actions) {
		document.getElementById(id)?.addEventListener('click', handler);
	}
};

// --- Botón atrás (hardware y chevron de la barra) ---------------------------

const quickInputOpen = () => {
	for (const widget of document.querySelectorAll('.quick-input-widget')) {
		if (widget.getClientRects().length > 0) {
			return true;
		}
	}
	return false;
};

const hideQuickInput = () => {
	// Los pickers que no son quick access comparten el widget pero no el
	// comando; el Escape sintético (keyCode 27) los cierra todos.
	const target = document.activeElement || document.body;
	const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
	Object.defineProperty(event, 'keyCode', { get: () => 27 });
	Object.defineProperty(event, 'which', { get: () => 27 });
	target.dispatchEvent(event);
	runCommand('workbench.action.closeQuickOpen');
};

window.vsdroidBack = () => {
	if (quickInputOpen()) {
		hideQuickInput();
		return true;
	}
	if (sidebarVisible()) {
		runCommand('workbench.action.closeSidebar');
		return true;
	}
	const wb = monacoWorkbench();
	if (wb && !wb.classList.contains('nopanel')) {
		runCommand('workbench.action.togglePanel');
		return true;
	}
	if (wb && !wb.classList.contains('noauxiliarybar')) {
		runCommand('workbench.action.toggleAuxiliaryBar');
		return true;
	}
	return false;
};

// --- Arranque ---------------------------------------------------------------

// create() devuelve IDisposable (cleanup), NO Promise. El workbench arranca en background.
// Esperamos a que esté listo detectando la clase .monaco-workbench en el host.
const workbenchDisposable = create(workbenchHost, {
	workspaceProvider,
	enableWorkspaceTrust: false,
	configurationDefaults: MOBILE_DEFAULTS
});

function waitForWorkbenchReady(): Promise<void> {
	return new Promise(resolve => {
		const check = () => {
			if (monacoWorkbench()) {
				resolve();
			} else {
				requestAnimationFrame(check);
			}
		};
		check();
	});
}

waitForWorkbenchReady().then(() => {
	const bootStatus = document.getElementById('vsdroid-boot-status');
	if (bootStatus) {
		bootStatus.remove();
	}
	wireTopbar();
	// En teléfono arrancamos con el editor a pantalla completa; el explorador
	// queda a un toque (botón de la barra superior).
	if (sidebarVisible()) {
		runCommand('workbench.action.closeSidebar');
	}
}).catch(error => {
	console.error('[vsdroid] fallo arrancando el workbench:', error);
	const bootStatus = document.getElementById('vsdroid-boot-status');
	if (bootStatus) {
		bootStatus.classList.add('error');
		bootStatus.textContent = 'Error arrancando el workbench: '
			+ ((error && (error.stack || error.message)) || String(error));
	}
});
