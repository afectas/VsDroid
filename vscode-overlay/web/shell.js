/*---------------------------------------------------------------------------------------------
 *  Copyright (c) vsdroid contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create, URI } from './out/vs/workbench/workbench.web.main.internal.js';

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

create(document.body, {
	workspaceProvider,
	enableWorkspaceTrust: false,
	configurationDefaults: {
		'workbench.startupEditor': 'none',
		'telemetry.telemetryLevel': 'off'
	}
});

// The workbench mounts into its own `.monaco-workbench` container appended to <body>.
const workbenchMounted = () => document.querySelector('.monaco-workbench') !== null;
const bootStatus = document.getElementById('vsdroid-boot-status');
if (bootStatus) {
	if (workbenchMounted()) {
		bootStatus.remove();
	} else {
		const observer = new MutationObserver(() => {
			if (workbenchMounted()) {
				bootStatus.remove();
				observer.disconnect();
			}
		});
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
	}
}
