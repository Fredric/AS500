/**
 * Ingest Monitor — one My Things / as500-images job, with generate timing.
 */

import { ago, duration } from '../format';
import type { ThingJobRow } from '../types';

/** Stage track per processor, matching the `stage` heartbeats as500-images sends. */
const STAGES_BY_PROCESSOR: Record<string, { label: string; stages: string[] }> = {
  'image.qwen_i2i': { label: 'sprite', stages: ['queued', 'downloading', 'generating', 'uploading'] },
  'vision.qwen3vl_describe': { label: 'describe', stages: ['queued', 'downloading', 'describing'] },
  'mesh.trellis2_glb': { label: '3D mesh', stages: ['queued', 'downloading', 'meshing', 'exporting', 'uploading'] },
};
const DEFAULT_TRACK = STAGES_BY_PROCESSOR['image.qwen_i2i'];

function trackFor(job: ThingJobRow) {
  return STAGES_BY_PROCESSOR[job.processor] ?? { ...DEFAULT_TRACK, label: job.processor };
}

function stageState(job: ThingJobRow, stages: string[], id: string): 'pending' | 'active' | 'done' | 'error' {
  if (job.state === 'failed' && (job.stage === id || (id === 'queued' && !job.stage))) return 'error';
  if (job.state === 'completed') return 'done';
  if (job.state === 'queued') return id === 'queued' ? 'active' : 'pending';
  const current = job.stage ?? 'downloading';
  const curIdx = stages.indexOf(current);
  const idx = stages.indexOf(id);
  if (idx < 0) return 'pending';
  if (idx < curIdx) return 'done';
  if (idx === curIdx) return 'active';
  return 'pending';
}

function liveElapsed(job: ThingJobRow): number | null {
  if (job.finishedAt && job.durationSec != null) return job.durationSec;
  if (job.startedAt) return (Date.now() - new Date(job.startedAt).getTime()) / 1000;
  return job.durationSec;
}

export default function ThingJobCard({ job }: { job: ThingJobRow }) {
  const stateClass = ['queued', 'processing', 'completed', 'failed'].includes(job.state)
    ? job.state
    : 'queued';
  const track = trackFor(job);

  return (
    <div className={`mon-job ${stateClass}`}>
      <div className="mon-job-head">
        <span className={`mon-badge ${stateClass}`}>{job.state}</span>
        {job.stalled && <span className="mon-badge stalled">stalled</span>}
        <span className="mon-job-name" title={job.thingName ?? undefined}>
          {job.thingName ?? `thing #${job.thingId}`}
        </span>
        <span className="mon-job-meta">
          <span>{track.label}</span>
          <span>thing #{job.thingId}</span>
          <span>user {job.userId}</span>
          {job.workingSize && <span>{job.workingSize}</span>}
          {job.backend && <span>{job.backend}</span>}
        </span>
      </div>

      <div className="mon-track">
        {track.stages.map((id) => (
          <span key={id} className={`mon-track-seg ${stageState(job, track.stages, id)}`} title={id} />
        ))}
      </div>
      <div className="mon-track-labels">
        {track.stages.map((id) => (
          <span key={id} className={stageState(job, track.stages, id)}>
            {id}
          </span>
        ))}
      </div>

      <div className="mon-job-stage">
        <span>
          <strong>{job.stage ?? job.state}</strong>
          {job.progress != null ? ` — ${job.progress}%` : ''}
        </span>
      </div>

      <div className="mon-job-counts">
        <span>
          generate <b>{duration(job.generateSec)}</b>
        </span>
        <span>
          job <b>{duration(job.jobSec)}</b>
        </span>
        <span>
          wall <b>{duration(liveElapsed(job))}</b>
        </span>
        <span>
          attempts <b>{job.attempts}</b>
        </span>
        <span>
          {job.finishedAt ? `finished ${ago(job.finishedAt)}` : `created ${ago(job.createdAt)}`}
        </span>
        {job.lockedBy && <span>runner {job.lockedBy}</span>}
      </div>

      {job.error && <div className="mon-job-error">{job.error}</div>}
    </div>
  );
}
