export type AppRole =
  | 'super_admin'
  | 'admin'
  | 'agent'
  | 'trader'
  | 'vendor'
  | 'installer';

export type ReviewStatus =
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'shifting_requested'
  | 'superseded';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role?: string;
  is_active?: boolean;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface UserRoleRow {
  id: string;
  user_id: string;
  role: AppRole;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface ProjectChecklistItem {
  key: string;
  label: string;
  required?: boolean;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  district: string | null;
  state: string | null;
  warehouse_name?: string | null;
  warehouse_latitude?: number | null;
  warehouse_longitude?: number | null;
  dispatch_checklist_config?: ProjectChecklistItem[] | null;
  status: 'active' | 'inactive' | 'completed';
  created_at: string;
}

export interface Village {
  id: string;
  project_id: string;
  name: string;
  code: string | null;
  created_at: string;
}

export interface ProjectAgent {
  id: string;
  project_id: string;
  agent_id: string;
  status: 'active' | 'inactive';
  assigned_at: string;
}

export interface Survey {
  id: string;
  project_id: string;
  village_id: string;
  agent_id: string;
  site_name: string | null;
  pole_id: string;
  latitude: number;
  longitude: number;
  suggested_latitude?: number | null;
  suggested_longitude?: number | null;
  gps_accuracy: number | null;
  captured_at: string;
  installation_type: string | null;
  recommended_wattage: string | null;
  shading_status: string | null;
  remarks: string | null;
  review_status: ReviewStatus;
  superseded_by_survey_id: string | null;
  created_at: string;
}

export interface SurveyMedia {
  id: string;
  survey_id: string;
  drive_file_id: string | null;
  thumbnail_drive_file_id: string | null;
  file_name: string;
  mime_type: string;
  file_size: number | null;
  width: number | null;
  height: number | null;
  checksum: string | null;
  media_type: 'original' | 'thumbnail';
  upload_status: string;
  created_at: string;
}

export interface SurveyReview {
  id: string;
  survey_id: string;
  reviewer_id: string;
  decision: ReviewStatus;
  reason: string | null;
  revision_reference: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface Cluster {
  id: string;
  project_id: string;
  name: string;
  code: string | null;
  status: 'draft' | 'finalized' | 'assigned';
  created_by: string | null;
  created_at: string;
}

export interface ClusterLocation {
  id: string;
  cluster_id: string;
  survey_id: string;
  added_at: string;
}

export interface Organization {
  id: string;
  name: string;
  type: 'trader' | 'vendor';
  gst_number: string | null;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id: string;
  org_role: 'owner' | 'manager' | 'staff';
  status: 'active' | 'inactive';
  created_at: string;
}

export interface ProjectParticipant {
  id: string;
  project_id: string;
  organization_id: string;
  role: 'trader' | 'vendor';
  assigned_at: string;
}
