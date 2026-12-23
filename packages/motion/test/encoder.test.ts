import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportEncoderArgs, pickExportEncoder } from '../src/node/encoder.ts';

test('asks NVENC for the quality that matches the x264 CRF', () => {
  const args = exportEncoderArgs('h264_nvenc', { crf: 18, preset: 'medium' });
  assert.equal(args[args.indexOf('-cq') + 1], '20');
  assert.deepEqual(exportEncoderArgs('libx264', { crf: 18, preset: 'medium' }), ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18']);
});

test('uses the graphics card only when a test encode works', { skip: process.platform !== 'linux' && 'needs a shell script as ffmpeg, and macOS always uses x264' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'neon-encoder-'));
  const fake = async (name: string, code: number) => {
    const file = join(dir, name);
    await writeFile(file, `#!/bin/sh\nexit ${code}\n`);
    await chmod(file, 0o755);
    return file;
  };
  try {
    const [card, noCard] = [await fake('card', 0), await fake('no-card', 1)];
    assert.equal(await pickExportEncoder(card, undefined), 'h264_nvenc');
    assert.equal(await pickExportEncoder(card, 'libx264'), 'libx264');
    assert.equal(await pickExportEncoder(noCard, undefined), 'libx264');
    assert.equal(await pickExportEncoder(join(dir, 'missing'), undefined), 'libx264');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
