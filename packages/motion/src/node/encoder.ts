/** Picks the H.264 encoder for an export: the graphics card when it works, otherwise x264. */
import { spawn } from 'node:child_process';

export type ExportEncoder = 'h264_nvenc' | 'libx264';

export interface EncoderQuality {
  /** x264 CRF. NVENC gets the level that looks the same. */
  crf: number;
  /** x264 preset; NVENC has its own. */
  preset: string;
}

/** Measured with VMAF on real exports: at this distance NVENC scores the same as x264 "medium" or higher. */
const NVENC_CQ_ABOVE_CRF = 2;
const PROBE_TIMEOUT_MS = 10_000;

export function exportEncoderArgs(encoder: ExportEncoder, { crf, preset }: EncoderQuality): string[] {
  switch (encoder) {
    case 'h264_nvenc':
      return [
        '-c:v', 'h264_nvenc', '-preset', 'p6', '-tune', 'hq', '-rc', 'vbr', '-cq', String(Math.min(51, crf + NVENC_CQ_ABOVE_CRF)), '-b:v', '0',
        '-spatial-aq', '1', '-temporal-aq', '1', '-rc-lookahead', '20', '-bf', '3', '-b_ref_mode', 'middle',
      ];
    case 'libx264':
      return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf)];
    default: {
      const exhaustive: never = encoder;
      return exhaustive;
    }
  }
}

export interface ExportSize {
  width: number;
  height: number;
}

/**
 * NVENC can be compiled in without a card, with a card too old for these options, or be asked for a frame it
 * cannot take (H.264 stops at 4096 pixels), so encode a few frames of the real size with the real options.
 */
function works(ffmpeg: string, encoder: ExportEncoder, { width, height }: ExportSize, signal?: AbortSignal): Promise<boolean> {
  const size = `${width - (width % 2)}x${height - (height % 2)}`;
  const args = [
    '-hide_banner', '-nostdin', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30`, '-frames:v', '5',
    ...exportEncoderArgs(encoder, { crf: 18, preset: 'medium' }), '-pix_fmt', 'yuv420p', '-f', 'null', '-',
  ];
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, args, { stdio: 'ignore', timeout: PROBE_TIMEOUT_MS, ...(signal && { signal }) });
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

/** `wanted` is NEON_EXPORT_ENCODER: "libx264" keeps the export on the processor, for the smallest file. */
export async function pickExportEncoder(
  ffmpeg: string,
  size: ExportSize,
  { wanted = process.env['NEON_EXPORT_ENCODER'], signal }: { wanted?: string | undefined; signal?: AbortSignal } = {},
): Promise<ExportEncoder> {
  if (wanted === 'libx264' || process.platform === 'darwin') return 'libx264';
  return (await works(ffmpeg, 'h264_nvenc', size, signal)) ? 'h264_nvenc' : 'libx264';
}
