export interface ScannedFileEntry {
  file: File;
  relativePath: string;
}

export const AUDIO_FILE_EXT_REGEX = /\.(mp3|flac|wav|m4a|aac|ogg|opus)$/i;
export const LRC_FILE_EXT_REGEX = /\.lrc$/i;

function isSupportedMediaOrLrc(name: string): boolean {
  return AUDIO_FILE_EXT_REGEX.test(name) || LRC_FILE_EXT_REGEX.test(name);
}

function normalizeRelativePath(rawPath: string, fallbackName: string): string {
  const cleaned = (rawPath || fallbackName).replace(/^\/+/, '');
  return cleaned || fallbackName;
}

export function fromFileList(fileList: FileList | File[]): ScannedFileEntry[] {
  return Array.from(fileList)
    .filter((file) => isSupportedMediaOrLrc(file.name))
    .map((file) => {
      const rawRel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      return {
        file,
        relativePath: normalizeRelativePath(rawRel, file.name),
      };
    });
}

async function readAllDirectoryEntries(
  reader: FileSystemDirectoryReader
): Promise<FileSystemEntry[]> {
  const allEntries: FileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    allEntries.push(...batch);
  }
  return allEntries;
}

async function traverseEntryRecursively(
  entry: FileSystemEntry,
  parentPath: string,
  out: ScannedFileEntry[]
): Promise<void> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    if (isSupportedMediaOrLrc(file.name)) {
      const rel = parentPath ? `${parentPath}/${file.name}` : file.name;
      out.push({
        file,
        relativePath: normalizeRelativePath(entry.fullPath || rel, file.name),
      });
    }
    return;
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    for (const child of children) {
      await traverseEntryRecursively(child, nextPath, out);
    }
  }
}

/**
 * Recursively scans dragged & dropped folders (including nested subfolder trees)
 * to extract all supported audio files and sidecar .lrc lyric files.
 */
export async function scanDataTransferRecursively(
  dataTransfer: DataTransfer
): Promise<ScannedFileEntry[]> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  if (entries.length === 0) {
    return fromFileList(dataTransfer.files);
  }

  const results: ScannedFileEntry[] = [];
  for (const entry of entries) {
    await traverseEntryRecursively(entry, '', results);
  }
  return results;
}

/**
 * Recursively walks a FileSystemDirectoryHandle (folder inside folder inside folder...)
 * and collects all audio files and .lrc files with their relative paths.
 */
export async function scanDirectoryHandleRecursively(
  dirHandle: FileSystemDirectoryHandle,
  prefix = dirHandle.name
): Promise<ScannedFileEntry[]> {
  const results: ScannedFileEntry[] = [];

  type IterHandle = FileSystemDirectoryHandle & {
    values(): AsyncIterable<FileSystemHandle>;
  };
  const iterable = dirHandle as IterHandle;

  for await (const handle of iterable.values()) {
    const nextPath = prefix ? `${prefix}/${handle.name}` : handle.name;
    if (handle.kind === 'file') {
      if (!isSupportedMediaOrLrc(handle.name)) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      results.push({
        file,
        relativePath: normalizeRelativePath(nextPath, file.name),
      });
    } else if (handle.kind === 'directory') {
      const nested = await scanDirectoryHandleRecursively(
        handle as FileSystemDirectoryHandle,
        nextPath
      );
      results.push(...nested);
    }
  }

  return results;
}
