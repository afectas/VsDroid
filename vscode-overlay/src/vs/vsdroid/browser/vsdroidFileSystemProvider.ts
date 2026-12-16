/*---------------------------------------------------------------------------------------------
 *  Copyright (c) vsdroid contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer, decodeBase64, encodeBase64 } from '../../base/common/buffer.js';
import { Event } from '../../base/common/event.js';
import { Disposable, IDisposable } from '../../base/common/lifecycle.js';
import { URI } from '../../base/common/uri.js';
import {
	FileSystemProviderCapabilities,
	FileSystemProviderErrorCode,
	FileType,
	IFileDeleteOptions,
	IFileOverwriteOptions,
	IFileSystemProviderWithFileFolderCopyCapability,
	IFileSystemProviderWithFileReadWriteCapability,
	IFileWriteOptions,
	IStat,
	IWatchOptions,
	createFileSystemProviderError
} from '../../platform/files/common/files.js';
import { ILogService } from '../../platform/log/common/log.js';

interface INativeEnvelope {
	readonly ok: boolean;
	readonly value?: unknown;
	readonly code?: string;
	readonly message?: string;
}

interface IVsdroidNativeBridge {
	call(op: string, args: Record<string, unknown>): Promise<string>;
}

interface INativeStat {
	readonly kind: 'file' | 'directory';
	readonly mtime: number;
	readonly ctime: number;
	readonly size: number;
}

interface INativeDirEntry {
	readonly name: string;
	readonly kind: 'file' | 'directory';
}

function nativeBridge(): IVsdroidNativeBridge {
	const bridge = (globalThis as { vsdroidNative?: IVsdroidNativeBridge }).vsdroidNative;
	if (!bridge) {
		throw createFileSystemProviderError('vsdroidNative bridge is not available', FileSystemProviderErrorCode.Unavailable);
	}
	return bridge;
}

const ERROR_CODES = new Map<string, FileSystemProviderErrorCode>(
	Object.values(FileSystemProviderErrorCode).map(value => [value as string, value as FileSystemProviderErrorCode])
);

/**
 * File system provider for the `file` scheme backed by the vsdroid Android bridge.
 * All paths are resolved inside the workspace root by the native side.
 */
export class VsdroidFileSystemProvider implements IFileSystemProviderWithFileReadWriteCapability, IFileSystemProviderWithFileFolderCopyCapability {

	// Android external storage is case-preserving and usually case-insensitive;
	// declaring PathCaseSensitive would let VS Code create colliding resources.
	readonly capabilities = FileSystemProviderCapabilities.FileReadWrite
		| FileSystemProviderCapabilities.FileFolderCopy;

	readonly onDidChangeCapabilities = Event.None;
	readonly onDidChangeFile = Event.None;

	constructor(private readonly logService: ILogService) { }

	watch(_resource: URI, _opts: IWatchOptions): IDisposable {
		// External changes (USB, other apps) are not watched; the explorer refreshes on demand.
		return Disposable.None;
	}

	async stat(resource: URI): Promise<IStat> {
		const value = await this.run<INativeStat>('fsStat', resource);
		return {
			type: value.kind === 'directory' ? FileType.Directory : FileType.File,
			mtime: value.mtime,
			ctime: value.ctime,
			size: value.size
		};
	}

	async readdir(resource: URI, maxChildren?: number): Promise<[string, FileType][]> {
		const args: Record<string, unknown> = typeof maxChildren === 'number' ? { maxChildren } : {};
		const entries = await this.run<INativeDirEntry[]>('fsReaddir', resource, args);
		return entries.map(entry => [entry.name, entry.kind === 'directory' ? FileType.Directory : FileType.File]);
	}

	async mkdir(resource: URI): Promise<void> {
		await this.run('fsMkdir', resource);
	}

	async delete(resource: URI, opts: IFileDeleteOptions): Promise<void> {
		if (opts.useTrash) {
			throw createFileSystemProviderError('Trash is not supported', FileSystemProviderErrorCode.Unavailable);
		}
		await this.run('fsDelete', resource, { recursive: opts.recursive });
	}

	async rename(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		if (from.path === to.path) {
			return;
		}
		await this.run('fsRename', from, { target: to.path, overwrite: opts.overwrite });
	}

	async copy(from: URI, to: URI, opts: IFileOverwriteOptions): Promise<void> {
		await this.run('fsCopy', from, { target: to.path, overwrite: opts.overwrite });
	}

	async readFile(resource: URI): Promise<Uint8Array> {
		const encoded = await this.run<string>('fsReadFile', resource);
		return decodeBase64(encoded).buffer;
	}

	async writeFile(resource: URI, content: Uint8Array, opts: IFileWriteOptions): Promise<void> {
		const data = encodeBase64(VSBuffer.wrap(content));
		await this.run('fsWriteFile', resource, {
			data,
			create: opts.create,
			overwrite: opts.overwrite
		});
	}

	private async run<T>(op: string, resource: URI, args: Record<string, unknown> = {}): Promise<T> {
		let raw: string;
		try {
			raw = await nativeBridge().call(op, { path: resource.path, ...args });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.logService.error(`[vsdroid] ${op} failed for ${resource.toString(true)}: ${message}`);
			throw createFileSystemProviderError(message, FileSystemProviderErrorCode.Unknown);
		}

		let envelope: INativeEnvelope;
		try {
			envelope = JSON.parse(raw) as INativeEnvelope;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.logService.error(`[vsdroid] ${op} returned invalid payload for ${resource.toString(true)}: ${message}`);
			throw createFileSystemProviderError(message, FileSystemProviderErrorCode.Unknown);
		}

		if (!envelope.ok) {
			const code = ERROR_CODES.get(envelope.code ?? '') ?? FileSystemProviderErrorCode.Unknown;
			const message = envelope.message ?? `vsdroid filesystem error (${envelope.code ?? 'Unknown'})`;
			if (code !== FileSystemProviderErrorCode.FileNotFound) {
				this.logService.trace(`[vsdroid] ${op} ${resource.toString(true)} -> ${code}: ${message}`);
			}
			throw createFileSystemProviderError(message, code);
		}

		return envelope.value as T;
	}
}
