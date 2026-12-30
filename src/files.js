import { lstat, open, rename, unlink } from 'node:fs/promises';
import { InputError } from './csv.js';

const MAX_BYTES = 2 * 1024 * 1024;

export async function readCsv(path, label) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new InputError(`${label}: use um arquivo de até 2 MiB.`);
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size <= MAX_BYTES) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_BYTES) throw new InputError(`${label}: limite de 2 MiB excedido.`);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size));
    } catch {
      throw new InputError(`${label}: conteúdo deve estar em UTF-8.`);
    }
  } finally {
    await file.close();
  }
}

export async function writeReport(path, content) {
  const temporary = `${path}.concilia.lock`;
  const file = await open(temporary, 'wx', 0o600);
  let published = false;
  try {
    try {
      const existing = await lstat(path).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (existing) throw Object.assign(new Error('Saída já existe.'), { code: 'EEXIST' });
      await file.writeFile(content, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
    published = true;
  } finally {
    if (!published) await unlink(temporary);
  }
}
