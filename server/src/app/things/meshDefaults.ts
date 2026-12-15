// Generation parameters for turning a Thing's generated sprite into a 3D GLB
// with TRELLIS.2. Static at runtime, editable here as a developer.
//
// Mirrors qwenDefaults.ts / describeDefaults.ts: these live in AS500 rather
// than in the as500-images worker so tuning never requires redeploying the
// GPU repo, and the values are snapshotted onto each job at enqueue time. The
// worker has no defaults of its own — if AS500 did not send a value, that is
// a bug, not something to paper over.
//
// Input is the Qwen-generated `processed.png`, not the source photo: the
// sprite is already a clean, isolated object, which is what TRELLIS.2 wants.

export interface MeshParams {
  model: string;
  /** Face budget after remeshing. TRELLIS.2's README uses 1M; a sprite needs far less. */
  decimationTarget: number;
  /** Baked PBR texture edge length in pixels. */
  textureSize: number;
}

function envNumber(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function envString(key: string, fallback: string): string {
  const raw = process.env[key];
  return raw === undefined || raw === '' ? fallback : raw;
}

/**
 * Read the current defaults. Called once per enqueue — the result is written
 * into the job row, so later edits never rewrite the history of jobs that
 * already ran.
 */
export function currentMeshParams(): MeshParams {
  return {
    model: envString('THINGS_MESH_MODEL', 'trellis2-4b'),
    decimationTarget: envNumber('THINGS_MESH_DECIMATION_TARGET', 200_000),
    textureSize: envNumber('THINGS_MESH_TEXTURE_SIZE', 2048),
  };
}

/** The processor key the GPU worker advertises in its capabilities list. */
export const MESH_PROCESSOR = 'mesh.trellis2_glb';
