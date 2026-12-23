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

test('uses the graphics card only when a test encode of the same size works', { skip: process.platform !== 'linux' && 'needs a shell script as ffmpeg, and macOS always uses x264' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'neon-encoder-'));
  const card = join(dir, 'card');
  await writeFile(card, '#!/bin/sh\ncase "$*" in *s=7680x*) exit 1 ;; *s=1920x1080:*) exit 0 ;; esac\nexec sleep 30\n');
  await chmod(card, 0o755);
  const hd = { width: 1921, height: 1081 };
  try {
    assert.equal(await pickExportEncoder(card, hd, { wanted: '' }), 'h264_nvenc');
    assert.equal(await pickExportEncoder(card, hd, { wanted: 'libx264' }), 'libx264');
    assert.equal(await pickExportEncoder(card, { width: 7680, height: 4320 }, { wanted: '' }), 'libx264');
    assert.equal(await pickExportEncoder(join(dir, 'missing'), hd, { wanted: '' }), 'libx264');
    const started = Date.now();
    await pickExportEncoder(card, { width: 640, height: 360 }, { wanted: '', signal: AbortSignal.timeout(100) });
    assert.ok(Date.now() - started < 5_000, 'a cancelled export does not wait for the test encode');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
