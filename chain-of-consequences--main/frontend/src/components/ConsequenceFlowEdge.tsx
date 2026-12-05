import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { CommitmentStatus } from '../types/protocol';

export interface ConsequenceEdgeData extends Record<string, unknown> {
  label: string;
  dominantStatus?: CommitmentStatus;
  bountySummary?: string;
}

export type ConsequenceFlowEdgeType = Edge<ConsequenceEdgeData, 'consequence'>;

const STATUS_DISPLAY: Record<CommitmentStatus, string> = {
  PENDING: 'Waiting',
  TRIGGERED: 'Bounty Open',
  EXECUTED: 'Paid & Settled',
  CANCELLED: 'Cancelled',
};

export function ConsequenceFlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<ConsequenceFlowEdgeType>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const status = data?.dominantStatus;

  let stroke = '#94A3B8';
  let strokeWidth = 1.75;
  let glowFilter = 'none';
  let textColor = 'text-slate-600';
  let borderColor = 'border-slate-200';
  let labelBg = 'bg-white';
  let strokeDasharray: string | undefined;
  let animated = false;

  if (status === 'TRIGGERED') {
    stroke = '#D97706';
    strokeWidth = 2.5;
    glowFilter = 'drop-shadow(0 0 6px rgba(217, 119, 6, 0.3))';
    textColor = 'text-amber-800';
    borderColor = 'border-amber-300';
    labelBg = 'bg-amber-50';
    animated = true;
  } else if (status === 'EXECUTED') {
    stroke = '#16A34A';
    strokeWidth = 2.5;
    glowFilter = 'drop-shadow(0 0 6px rgba(22, 163, 74, 0.25))';
    textColor = 'text-emerald-800';
    borderColor = 'border-emerald-300';
    labelBg = 'bg-emerald-50';
  } else if (status === 'PENDING') {
    stroke = '#EAB308';
    strokeWidth = 2;
    glowFilter = 'none';
    textColor = 'text-yellow-800';
    borderColor = 'border-yellow-300';
    labelBg = 'bg-yellow-50';
  } else if (status === 'CANCELLED') {
    stroke = '#DC2626';
    strokeWidth = 1.75;
    strokeDasharray = '5 4';
    glowFilter = 'none';
    textColor = 'text-red-800';
    borderColor = 'border-red-300';
    labelBg = 'bg-red-50';
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={animated ? 'edge-flow-active' : undefined}
        style={{
          stroke,
          strokeWidth,
          strokeDasharray,
          filter: glowFilter,
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className={`px-2.5 py-1 rounded ${labelBg} border ${borderColor} shadow-xs text-[11px] font-medium tabular-nums ${textColor} whitespace-nowrap`}
        >
          {data?.bountySummary && status
            ? `${data.bountySummary} · ${STATUS_DISPLAY[status]}`
            : data?.label ?? 'Depends on'}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
