import fs from 'node:fs';
import path from 'node:path';

export async function importDirectory(root: string) {
  const files: Array<{ name: string; data: Uint8Array; modifiedAt: number }> = [];
  let remainingBytes = 64 * 1024 * 1024;
  let remainingEntries = 2000;
  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > 16) throw new Error('Folder exceeds the import depth limit.');
    const original = await fs.promises.lstat(directory);
    const verifyDirectory = async () => {
      const current = await fs.promises.lstat(directory);
      if (!original.isDirectory() || !current.isDirectory() ||
          original.dev !== current.dev || original.ino !== current.ino ||
          await fs.promises.realpath(directory) !== directory) {
        throw new Error('Folder changed during import.');
      }
    };
    await verifyDirectory();
    const entries = await fs.promises.opendir(directory);
    for await (const entry of entries) {
      await verifyDirectory();
      if (--remainingEntries < 0) throw new Error('Folder exceeds the import entry limit.');
      const candidate = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(candidate, depth + 1);
      } else if (entry.isFile()) {
        const before = await fs.promises.lstat(candidate);
        if (!before.isFile() || before.nlink !== 1 ||
            await fs.promises.realpath(candidate) !== candidate) {
          throw new Error('File changed during import or is linked.');
        }
        const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
        const file = await fs.promises.open(candidate, flags);
        try {
          const stat = await file.stat();
          const current = await fs.promises.lstat(candidate);
          if (!stat.isFile() || stat.nlink !== 1 || !current.isFile() ||
              stat.dev !== before.dev || stat.ino !== before.ino ||
              stat.dev !== current.dev || stat.ino !== current.ino ||
              await fs.promises.realpath(candidate) !== candidate) {
            throw new Error('File changed during import.');
          }
          if (stat.size > Math.min(16 * 1024 * 1024, remainingBytes)) {
            throw new Error('Folder exceeds the import size limit.');
          }
          const data = Buffer.alloc(stat.size);
          const { bytesRead } = await file.read(data, 0, data.length, 0);
          if (bytesRead !== stat.size || (await file.stat()).size !== stat.size) {
            throw new Error('File size changed during import.');
          }
          await verifyDirectory();
          remainingBytes -= bytesRead;
          files.push({
            name: path.relative(root, candidate).split(path.sep).join('/'),
            data: new Uint8Array(data),
            modifiedAt: stat.mtimeMs,
          });
        } finally {
          await file.close();
        }
      }
    }
    await verifyDirectory();
  }
  await visit(root, 0);
  return files;
}

