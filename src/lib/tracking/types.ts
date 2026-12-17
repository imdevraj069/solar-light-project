export type TrackingSubjectType = 'trip' | string;

export interface TrackingPolicy {
  intervalSeconds: number; // Confirmed default: 50s
  retentionDays: number;   // Confirmed default: 30 days
}

export interface TrackingContext {
  appId: string;
  organizationId?: string | null;
  projectId?: string | null;
  subjectType: TrackingSubjectType;
  subjectId: string;
  assignedUserId: string;
  status: 'assigned' | 'active' | 'completed' | 'aborted' | 'replaced';
  policy: TrackingPolicy;
}

export interface LocationPoint {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  speedMps?: number | null;
  heading?: number | null;
  recordedAt: string; // ISO-8601 UTC
}

export interface TrackingBroadcastEvent {
  type: 'location_update' | 'latest_position' | 'trip_status';
  subjectType: TrackingSubjectType;
  subjectId: string;
  point?: LocationPoint;
  status?: string;
  serverTimestamp: string;
}
